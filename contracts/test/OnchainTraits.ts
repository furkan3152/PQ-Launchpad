import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toHex, type Hex } from "viem";
import { KeyPurpose } from "@qwaddle/pq-signer";

import { deploy, key, openPops, pubHex } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;

/** RLE-encode 1024 colour indices as (count, colour) byte pairs. */
export function rle(pixels: number[]): Hex {
  const out: number[] = [];
  let i = 0;
  while (i < pixels.length) {
    let n = 1;
    while (i + n < pixels.length && pixels[i + n] === pixels[i] && n < 255) n++;
    out.push(n, pixels[i]!);
    i += n;
  }
  return toHex(Uint8Array.from(out));
}

const fill = (c: number) => rle(Array(1024).fill(c));
/** A 4x4 square of colour c at (x, y), transparent elsewhere. */
function square(c: number, x: number, y: number) {
  const px = Array(1024).fill(0);
  for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) px[(y + dy) * 32 + x + dx] = c;
  return rle(px);
}

async function setupCreator(env: Env) {
  const w = env.wallets[1]!;
  const main = key("creator");
  const rec = key("creator", KeyPurpose.Recovery);
  await env.vault.write.openAccount(
    [pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)],
    { account: w.account },
  );
  return { w, id: await env.vault.read.accountCount() };
}

async function traitCollection(env: Env, creator: { w: Env["wallets"][number]; id: bigint }, maxSupply = 200n) {
  await env.factory.write.createCollection(
    [
      {
        name: "Ice Test",
        symbol: "ICE",
        description: "Pixel penguins for tests",
        baseURI: "",
        maxSupply,
        price: 0n,
        maxPerWallet: 200n,
        startTime: 0n,
        endTime: 0n,
        royaltyBps: 0,
        creatorAccountId: creator.id,
      },
    ],
    { account: creator.w.account },
  );
  const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
  return env.viem.getContractAt("QwaddleCollection", addr!);
}

function decodeDataUri(uri: string) {
  const prefix = "data:application/json;base64,";
  assert.ok(uri.startsWith(prefix));
  return JSON.parse(Buffer.from(uri.slice(prefix.length), "base64").toString("utf8"));
}

describe("On-chain trait collections", () => {
  it("lets only the creator set traits, then seals them forever", async () => {
    const env = await deploy();
    const creator = await setupCreator(env);
    const col = await traitCollection(env, creator);
    const { revertWithCustomError } = env.viem.assertions;
    const other = env.wallets[2]!;
    const as = { account: creator.w.account };

    assert.equal(await col.read.onchainTraits(), true);
    assert.equal(await col.read.sealed_(), false);
    await revertWithCustomError(col.write.mint([1n, creator.id], as), col, "NotSealed");
    await revertWithCustomError(col.write.setPalette(["0x112233"], { account: other.account }), col, "NotCreator");
    // Traits need a palette first.
    await col.write.addCategory(["Background"], as);
    await revertWithCustomError(col.write.addTraits([0n, ["Night"], [10], [fill(1)]], as), col, "BadTraits");
    await revertWithCustomError(col.write.seal(as), col, "BadTraits");

    await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as); // 3 colours
    await revertWithCustomError(col.write.setPalette(["0x000000"], as), col, "BadTraits");
    await col.write.addTraits([0n, ["Night", "Dawn"], [30, 10], [fill(1), fill(2)]], as);
    await col.write.addCategory(["Hat"], as);
    await col.write.addTraits([1n, ["None", "Beanie"], [1, 1], [fill(0), square(3, 10, 2)]], as);
    await col.write.seal(as);

    await revertWithCustomError(col.write.addCategory(["Late"], as), col, "Sealed");
    await revertWithCustomError(col.write.addTraits([1n, ["X"], [1], [fill(3)]], as), col, "Sealed");
    assert.equal(await col.read.categoryCount(), 2n);
    const [name, count, total] = await col.read.category([0n]);
    assert.deepEqual([name, count, total], ["Background", 2n, 40n]);
    const [, , layer] = await col.read.trait([1n, 1n]);
    assert.equal(layer, square(3, 10, 2));
  });

  it("rejects malformed layers and JSON-unsafe names", async () => {
    const env = await deploy();
    const creator = await setupCreator(env);
    const col = await traitCollection(env, creator);
    const as = { account: creator.w.account };
    const { revertWithCustomError } = env.viem.assertions;
    await col.write.setPalette(["0x0a0e241c2b5e"], as);
    await col.write.addCategory(["Body"], as);

    const short = rle(Array(1023).fill(1));
    const badColour = fill(3); // palette has only 2 colours
    const zeroRun = ("0x00" + fill(1).slice(2)) as Hex;
    for (const layer of [short, badColour, zeroRun, "0x" as Hex, "0x01" as Hex]) {
      await revertWithCustomError(col.write.addTraits([0n, ["x"], [1], [layer]], as), col, "BadLayer");
    }
    for (const bad of ['a"b', "a\\b", "", "x".repeat(33), "tab\there"]) {
      await revertWithCustomError(col.write.addTraits([0n, [bad], [1], [fill(1)]], as), col, "BadText");
    }
    await revertWithCustomError(col.write.addTraits([0n, ["w"], [0], [fill(1)]], as), col, "BadTraits");
    await revertWithCustomError(col.write.addTraits([0n, ["w"], [10_001], [fill(1)]], as), col, "BadTraits");
    await revertWithCustomError(col.write.addCategory(['"evil'], as), col, "BadText");
  });

  it("refuses JSON-unsafe collection names at creation", async () => {
    const env = await deploy();
    const creator = await setupCreator(env);
    await assert.rejects(
      env.factory.write.createCollection(
        [
          {
            name: 'Evil","image":"x',
            symbol: "E",
            description: "",
            baseURI: "",
            maxSupply: 1n,
            price: 0n,
            maxPerWallet: 1n,
            startTime: 0n,
            endTime: 0n,
            royaltyBps: 0,
            creatorAccountId: creator.id,
          },
        ],
        { account: creator.w.account },
      ),
    );
  });

  it("mints into the vault with weighted traits and renders metadata on-chain", async () => {
    const env = await deploy();
    const creator = await setupCreator(env);
    const col = await traitCollection(env, creator);
    const as = { account: creator.w.account };
    await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
    await col.write.addCategory(["Background"], as);
    await col.write.addTraits([0n, ["Night", "Dawn"], [9, 1], [fill(1), fill(2)]], as);
    await col.write.addCategory(["Hat"], as);
    await col.write.addTraits([1n, ["None", "Beanie"], [1, 1], [fill(0), square(3, 10, 2)]], as);
    await col.write.seal(as);

    for (let i = 0; i < 8; i++) await col.write.mint([20n, creator.id], as); // 160 tokens
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), creator.id);
    await env.networkHelpers.mine(2); // the last batch's target block must be in the past
    await col.write.reveal([20n], as); // store the seeds (a later mint or transfer would too)

    const counts = [0, 0];
    const hats = [0, 0];
    for (let id = 1n; id <= 160n; id++) {
      const [bg, hat] = await col.read.traitsOf([id]);
      counts[Number(bg)]!++;
      hats[Number(hat)]!++;
    }
    // Night has weight 9/10: expect ~144 of 160; allow a wide margin.
    assert.ok(counts[0]! > 120 && counts[1]! > 3, `background split ${counts}`);
    assert.ok(hats[0]! > 50 && hats[1]! > 50, `hat split ${hats}`);

    const meta = decodeDataUri(await col.read.tokenURI([1n]));
    assert.equal(meta.name, "Ice Test #1");
    assert.equal(meta.description, "Pixel penguins for tests");
    assert.equal(meta.attributes.length, 2);
    assert.equal(meta.attributes[0].trait_type, "Background");
    const svg = Buffer.from(meta.image.replace("data:image/svg+xml;base64,", ""), "base64").toString("utf8");
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
    const [bg, hat] = await col.read.traitsOf([1n]);
    assert.ok(svg.includes(bg === 0n ? 'fill="#0a0e24"' : 'fill="#1c2b5e"'));
    assert.equal(svg.includes('fill="#ff9a3c"'), hat === 1n);
    assert.equal(await col.read.imageOf([1n]), svg);

    const cmeta = decodeDataUri(await col.read.contractURI());
    assert.equal(cmeta.name, "Ice Test");
    await assert.rejects(col.read.tokenURI([999n]));
  });

  it("renders a worst-case layer stack within RPC gas limits", async () => {
    const env = await deploy();
    const creator = await setupCreator(env);
    const col = await traitCollection(env, creator, 5n);
    const as = { account: creator.w.account };
    const palette = Array.from({ length: 255 }, (_, i) => [i, 255 - i, (i * 7) & 255]).flat();
    await col.write.setPalette([toHex(Uint8Array.from(palette))], as);
    // Checkerboard of alternating colours: every pixel is its own rect.
    const noisy = rle(Array.from({ length: 1024 }, (_, i) => 1 + ((i + Math.floor(i / 32)) % 2) * 100));
    for (let c = 0; c < 16; c++) {
      await col.write.addCategory([`C${c}`], as);
      await col.write.addTraits([BigInt(c), ["noise"], [1], [noisy]], as);
    }
    await col.write.seal(as);
    await col.write.mint([1n, creator.id], as);
    await env.networkHelpers.mine(2);
    await col.write.reveal([1n], as);
    const gas = await env.publicClient.estimateContractGas({
      address: col.address,
      abi: col.abi,
      functionName: "tokenURI",
      args: [1n],
    });
    console.log(`      worst-case tokenURI gas: ${gas}`);
    assert.ok(gas < 30_000_000n);
    const meta = decodeDataUri(await col.read.tokenURI([1n]));
    assert.equal(meta.attributes.length, 16);
  });

  it("keeps URI-mode collections working unchanged", async () => {
    const env = await deploy();
    const creator = await setupCreator(env);
    await env.factory.write.createCollection(
      [
        {
          name: "Uri",
          symbol: "U",
          description: "",
          baseURI: "ipfs://cid/",
          maxSupply: 3n,
          price: 0n,
          maxPerWallet: 3n,
          startTime: 0n,
          endTime: 0n,
          royaltyBps: 0,
          creatorAccountId: creator.id,
        },
      ],
      { account: creator.w.account },
    );
    const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    assert.equal(await col.read.sealed_(), true);
    await env.viem.assertions.revertWithCustomError(
      col.write.addCategory(["x"], { account: creator.w.account }),
      col,
      "Sealed",
    );
    await col.write.mint([1n, creator.id], { account: creator.w.account });
    assert.equal(await col.read.tokenURI([1n]), "ipfs://cid/1");
    assert.deepEqual(await col.read.traitsOf([1n]), []);
  });
});

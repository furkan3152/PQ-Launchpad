/**
 * Testnet frame (only when the app runs on Robinhood Chain Testnet, chain 46630): the slim
 * ribbon above the header, the "Get test ETH" dialog and the low-balance hint next to mint
 * buttons. On mainnet every export here renders nothing.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { parseEther, type Hex } from "viem";
import { useApp } from "../state";
import { IS_TESTNET, TESTNET_CHAIN } from "../lib/pebbles";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { Modal } from "./Overlay";
import { eth, useLoad } from "./core";

/** Below this testnet balance the mint buttons show a "get test ETH" hint. */
export const LOW_BALANCE = parseEther("0.003");

const TESTNET_RPC = "https://rpc.testnet.chain.robinhood.com";

export interface Faucet {
  name: string;
  url: string;
  note: string;
}

export const FAUCETS: Faucet[] = [
  { name: "Robinhood Chain faucet", url: "https://faucet.testnet.chain.robinhood.com/", note: "The official faucet of Robinhood Chain. Paste your wallet address." },
  { name: "Alchemy", url: "https://www.alchemy.com/faucets/robinhood-testnet", note: "0.1 test ETH every 24 h. The wallet needs at least 0.001 ETH on Ethereum mainnet." },
  { name: "QuickNode", url: "https://faucet.quicknode.com/robinhood/testnet", note: "Connect or paste your wallet. The page shows its own limits and checks." },
  { name: "Chainstack", url: "https://faucet.chainstack.com/robinhood-chain-testnet-faucet", note: "Paste your wallet address. The page shows its own limits and checks." },
];

// ------------------------------------------------------------------ open the dialog from anywhere

let open = false;
const listeners = new Set<() => void>();
const setOpen = (v: boolean) => {
  open = v;
  listeners.forEach((f) => f());
};
/** Opens the "Get test ETH" dialog (testnet only). */
export const openTestEth = () => IS_TESTNET && setOpen(true);

/** Mounted once in App: the dialog itself. */
export function TestEthHost() {
  const isOpen = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => open,
  );
  if (!IS_TESTNET) return null;
  return <TestEthModal open={isOpen} onClose={() => setOpen(false)} />;
}

/** Asks the wallet to add (and switch to) Robinhood Chain Testnet. */
export async function addTestnetToWallet(): Promise<"added" | "no-wallet"> {
  const eth = window.ethereum;
  if (!eth) return "no-wallet";
  const chainId = `0x${TESTNET_CHAIN.toString(16)}` as Hex;
  const explorer = import.meta.env.VITE_EXPLORER_URL as string | undefined;
  await eth.request({
    method: "wallet_addEthereumChain",
    params: [
      {
        chainId,
        chainName: "Robinhood Chain Testnet",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: [TESTNET_RPC],
        ...(explorer ? { blockExplorerUrls: [explorer] } : {}),
      },
    ],
  } as never);
  return "added";
}

function TestEthModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { chain } = useApp();
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "err"; text?: string }>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open) {
      setState({ kind: "idle" });
      setCopied(false);
    }
  }, [open]);
  const add = async () => {
    setState({ kind: "busy" });
    try {
      const r = await addTestnetToWallet();
      setState(r === "no-wallet" ? { kind: "err", text: "No browser wallet found. Install an EVM wallet first." } : { kind: "ok", text: "Robinhood Chain Testnet is in your wallet." });
    } catch (e) {
      const code = (e as { code?: number }).code;
      setState({ kind: "err", text: code === 4001 ? "You declined in your wallet. Nothing changed." : "The wallet could not add the network. Add it by hand: chain id 46630, RPC " + TESTNET_RPC + "." });
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Get test ETH"
      description="Testnet ETH is free and has no value. You need a little for network fees and test mints (0.0014 test ETH per Genesis)."
      footer={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="stack">
        <ol className="tn-faucets">
          {FAUCETS.map((f, i) => (
            <li key={f.url} className="tn-faucet px-frame">
              <span className="tn-faucet-n" aria-hidden>
                {i + 1}
              </span>
              <div className="grow stack tight">
                <a className="tn-faucet-name" href={f.url} target="_blank" rel="noreferrer noopener">
                  {f.name} <Icon name="ext" size="sm" />
                </a>
                <span className="small muted">{f.note}</span>
              </div>
            </li>
          ))}
        </ol>
        {chain && (
          <div className="tn-addr">
            <span className="small faint">Your wallet address</span>
            <div className="row tight">
              <code className="mono small break grow">{chain.account}</code>
              <Button
                size="sm"
                variant="ghost"
                icon={copied ? "check" : "copy"}
                onClick={() => {
                  void navigator.clipboard?.writeText(chain.account).then(() => setCopied(true), () => undefined);
                }}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
        <Button icon="plus" onClick={() => void add()} loading={state.kind === "busy"}>
          Add Robinhood Chain Testnet to wallet
        </Button>
        {state.text && (
          <p className={`small ${state.kind === "err" ? "err" : "ok"}`} role="status">
            {state.text}
          </p>
        )}
        <p className="hint">Faucets are run by their own teams, not by Qwaddle. Never pay for test ETH.</p>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ ribbon

/** Slim ribbon above the header on testnet. */
export function TestnetRibbon() {
  if (!IS_TESTNET) return null;
  return (
    <div className="tn-ribbon" role="note" aria-label="Testnet notice">
      <a className="tn-ribbon-main" href="https://qwaddle.app" target="_blank" rel="noreferrer noopener">
        <span className="tn-ribbon-tag">TESTNET</span>
        <span className="tn-ribbon-txt">test ETH only · Genesis mainnet mint Fri Dec 11, 13:30 UTC</span>
      </a>
      <a className="tn-ribbon-link hide-s" href="https://qwaddle.app" target="_blank" rel="noreferrer noopener" tabIndex={-1}>
        qwaddle.app <Icon name="ext" size="sm" />
      </a>
    </div>
  );
}

// ------------------------------------------------------------------ low balance

/** "Low on test ETH" next to a mint button, when the connected wallet has < 0.003 test ETH. */
export function LowBalanceHint() {
  const { chain, version } = useApp();
  const on = IS_TESTNET && !!chain && chain.chainId === TESTNET_CHAIN;
  const { data: bal } = useLoad(() => (on && chain ? chain.publicClient.getBalance({ address: chain.account }) : null), [on, chain, version]);
  if (!on || bal === undefined || bal >= LOW_BALANCE) return null;
  return (
    <div className="tn-low" role="status">
      <Icon name="alert" size="sm" />
      <span className="grow">
        Low on test ETH ({eth(bal, 4)} ETH). Grab some free test ETH first.
      </span>
      <button type="button" className="tn-low-btn" onClick={openTestEth}>
        Get test ETH
      </button>
    </div>
  );
}

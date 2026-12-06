// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {PixelLayers} from "./PixelLayers.sol";

/**
 * @title QwaddleRenderer
 * @notice Stateless renderer: turns stacked pixel layers into an on-chain SVG and
 *         ERC-721 metadata JSON. Strings passed in must already be JSON-safe (the
 *         collection enforces that when they are stored).
 */
contract QwaddleRenderer {
    /// SVG of `layers` drawn bottom to top. Malformed input reverts.
    function svg(bytes[] memory layers, bytes memory palette) public pure returns (string memory) {
        bytes memory canvas = new bytes(PixelLayers.PIXELS);
        for (uint256 i = 0; i < layers.length; ++i) {
            _paint(canvas, layers[i]);
        }
        // Worst case: 1024 one-pixel rects of at most 58 bytes plus header, footer and
        // 32 bytes of slack for the word-sized literal writes.
        bytes memory out = new bytes(60_000);
        bytes memory header = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges">';
        uint256 o;
        assembly ("memory-safe") {
            o := add(out, 32)
            mcopy(o, add(header, 32), mload(header))
            o := add(o, mload(header))
        }
        o = _rects(canvas, palette, o);
        assembly ("memory-safe") {
            mstore(o, "</svg>")
            o := add(o, 6)
            mstore(out, sub(o, add(out, 32)))
        }
        return string(out);
    }

    /// Writes one <rect> per horizontal run of equal non-transparent pixels at `o`.
    function _rects(bytes memory canvas, bytes memory palette, uint256 o) private pure returns (uint256) {
        assembly ("memory-safe") {
            function num(p, v) -> r {
                r := p
                if gt(v, 9) {
                    mstore8(r, add(48, div(v, 10)))
                    r := add(r, 1)
                }
                mstore8(r, add(48, mod(v, 10)))
                r := add(r, 1)
            }
            function hex2(p, v) {
                let chars := "0123456789abcdef"
                mstore8(p, byte(shr(4, v), chars))
                mstore8(add(p, 1), byte(and(v, 0x0f), chars))
            }
            let paletteLen := div(mload(palette), 3)
            let c := add(canvas, 32)
            for { let i := 0 } lt(i, 1024) {} {
                let x := mod(i, 32)
                let color := byte(0, mload(add(c, i)))
                let run := 1
                for {} and(lt(add(x, run), 32), eq(byte(0, mload(add(c, add(i, run)))), color)) {} {
                    run := add(run, 1)
                }
                if color {
                    if gt(color, paletteLen) { revert(0, 0) }
                    mstore(o, '<rect x="')
                    o := num(add(o, 9), x)
                    mstore(o, '" y="')
                    o := num(add(o, 5), div(i, 32))
                    mstore(o, '" width="')
                    o := num(add(o, 9), run)
                    mstore(o, '" height="1" fill="#')
                    o := add(o, 20)
                    let rgb := mload(add(add(palette, 32), mul(sub(color, 1), 3)))
                    hex2(o, byte(0, rgb))
                    hex2(add(o, 2), byte(1, rgb))
                    hex2(add(o, 4), byte(2, rgb))
                    mstore(add(o, 6), '"/>')
                    o := add(o, 9)
                }
                i := add(i, run)
            }
        }
        return o;
    }

    /// Paints an RLE layer onto the 1024-byte canvas; colour 0 keeps what is below.
    function _paint(bytes memory canvas, bytes memory rle) private pure {
        assembly ("memory-safe") {
            let len := mload(rle)
            if mod(len, 2) { revert(0, 0) }
            let c := add(canvas, 32)
            let src := add(rle, 32)
            let end := add(src, len)
            let pos := 0
            for {} lt(src, end) { src := add(src, 2) } {
                let w := mload(src)
                let count := byte(0, w)
                let color := byte(1, w)
                if gt(add(pos, count), 1024) { revert(0, 0) }
                if color {
                    for { let k := 0 } lt(k, count) { k := add(k, 1) } {
                        mstore8(add(c, add(pos, k)), color)
                    }
                }
                pos := add(pos, count)
            }
        }
    }

    /// @notice data: URI with the token's JSON metadata; categories[i] pairs with traits[i].
    function tokenURI(
        string memory tokenName,
        string memory description,
        string[] memory categories,
        string[] memory traits,
        bytes[] memory layers,
        bytes memory palette
    ) external pure returns (string memory) {
        bytes memory attrs;
        for (uint256 i = 0; i < categories.length; ++i) {
            attrs = abi.encodePacked(
                attrs,
                i == 0 ? "" : ",",
                '{"trait_type":"',
                categories[i],
                '","value":"',
                traits[i],
                '"}'
            );
        }
        bytes memory json = abi.encodePacked(
            '{"name":"',
            tokenName,
            '","description":"',
            description,
            '","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg(layers, palette))),
            '","attributes":[',
            attrs,
            "]}"
        );
        return string(abi.encodePacked("data:application/json;base64,", Base64.encode(json)));
    }

    /// data: URI with collection-level metadata (contractURI).
    function contractURI(string memory name, string memory description, bytes[] memory previewLayers, bytes memory palette)
        external
        pure
        returns (string memory)
    {
        bytes memory json = abi.encodePacked(
            '{"name":"',
            name,
            '","description":"',
            description,
            '","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg(previewLayers, palette))),
            '"}'
        );
        return string(abi.encodePacked("data:application/json;base64,", Base64.encode(json)));
    }
}

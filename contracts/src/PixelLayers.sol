// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/**
 * @title PixelLayers
 * @notice Format helpers for 32x32 palette-indexed pixel layers.
 *
 * A layer is run-length encoded as byte pairs (count, colorIndex), count 1..255, that
 * cover exactly 1024 pixels in row-major order. Colour index 0 is transparent; index i
 * (1-based) refers to palette entry i-1. A palette is 3 bytes (RGB) per colour.
 */
library PixelLayers {
    uint256 internal constant SIZE = 32;
    uint256 internal constant PIXELS = 1024;
    uint256 internal constant MAX_PALETTE = 255;

    error BadLayer();

    /// Reverts unless `rle` is a well-formed layer for a palette of `paletteLen` colours.
    function validate(bytes memory rle, uint256 paletteLen) internal pure {
        if (rle.length == 0 || rle.length % 2 != 0) revert BadLayer();
        uint256 total;
        for (uint256 i = 0; i < rle.length; i += 2) {
            uint256 count = uint8(rle[i]);
            uint256 color = uint8(rle[i + 1]);
            if (count == 0 || color > paletteLen) revert BadLayer();
            total += count;
        }
        if (total != PIXELS) revert BadLayer();
    }

    /// Paints a validated layer onto `canvas` (1024 colour indices); index 0 keeps what is below.
    function paint(bytes memory canvas, bytes memory rle) internal pure {
        uint256 pos;
        for (uint256 i = 0; i < rle.length; i += 2) {
            uint256 count = uint8(rle[i]);
            bytes1 color = rle[i + 1];
            if (color != 0) {
                for (uint256 k = 0; k < count; ++k) {
                    canvas[pos + k] = color;
                }
            }
            pos += count;
        }
    }
}

/**
 * @title SSTORE2
 * @notice Stores immutable bytes as contract code: much cheaper than storage slots for
 *         kilobytes of data. The deployed code is a STOP byte followed by the data, so it
 *         can never be called.
 */
library SSTORE2 {
    error WriteFailed();

    function write(bytes memory data) internal returns (address pointer) {
        // 0x61 LLLL 80 600a 3d 39 3d f3 | 00 | data
        bytes memory code = abi.encodePacked(hex"61", uint16(data.length + 1), hex"80600a3d393df300", data);
        assembly ("memory-safe") {
            pointer := create(0, add(code, 32), mload(code))
        }
        if (pointer == address(0)) revert WriteFailed();
    }

    function read(address pointer) internal view returns (bytes memory data) {
        uint256 size = pointer.code.length;
        if (size == 0) return data;
        data = new bytes(size - 1);
        assembly ("memory-safe") {
            extcodecopy(pointer, add(data, 32), 1, sub(size, 1))
        }
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/**
 * @title LMSVerifier
 * @notice Leighton-Micali hash-based signature verification (RFC 8554, NIST SP 800-208)
 *         using the SHA-256 precompile.
 *
 * `verify` accepts every SHA-256/n=32 parameter set (LMS H5..H25, LM-OTS W1..W8) so that
 * it can be checked against the RFC 8554 Appendix F vectors. Contracts must call
 * `verifyQwaddle`, which only accepts LMS_SHA256_M32_H10 with LMOTS_SHA256_N32_W4.
 *
 * Neither function reverts on malformed input: every parsing failure returns false.
 */
library LMSVerifier {
    uint16 private constant D_PBLC = 0x8080;
    uint16 private constant D_MESG = 0x8181;
    uint16 private constant D_LEAF = 0x8282;
    uint16 private constant D_INTR = 0x8383;

    uint32 internal constant LMS_SHA256_M32_H10 = 6;
    uint32 internal constant LMOTS_SHA256_N32_W4 = 3;
    uint256 internal constant PUBLIC_KEY_LENGTH = 56;
    /// 4 (q) + 4 (type) + 32 (C) + 67*32 (y) + 4 (type) + 10*32 (path)
    uint256 internal constant QWADDLE_SIG_LENGTH = 2508;
    uint256 internal constant QWADDLE_LEAVES = 1024;

    /// @notice Strict verification for the single parameter set used by Qwaddle.
    function verifyQwaddle(bytes memory pub, bytes32 message, bytes memory sig) internal view returns (bool) {
        if (pub.length != PUBLIC_KEY_LENGTH || sig.length != QWADDLE_SIG_LENGTH) return false;
        if (_u32(pub, 0) != LMS_SHA256_M32_H10 || _u32(pub, 4) != LMOTS_SHA256_N32_W4) return false;
        return verify(pub, abi.encodePacked(message), sig);
    }

    /// @notice RFC 8554 Algorithm 6a (LMS signature verification).
    function verify(bytes memory pub, bytes memory message, bytes memory sig) internal view returns (bool) {
        if (pub.length != PUBLIC_KEY_LENGTH || sig.length < 8) return false;
        uint32 lmsType = _u32(pub, 0);
        uint32 otsType = _u32(pub, 4);
        (bool okL, uint256 h) = _lmsParams(lmsType);
        (bool okO, uint256 w, uint256 p, uint256 ls) = _otsParams(otsType);
        if (!okL || !okO) return false;
        if (sig.length != 44 + 32 * p + 32 * h) return false;
        if (_u32(sig, 4) != otsType) return false;
        if (_u32(sig, 40 + 32 * p) != lmsType) return false;
        if (_u32(sig, 0) >= (uint256(1) << h)) return false;
        bytes32 kc = _otsCandidate(pub, message, sig, w, p, ls);
        return _root(bytes16(_b32(pub, 8)), _u32(sig, 0), kc, sig, 44 + 32 * p, h) == _b32(pub, 24);
    }

    /// Q = H(I || u32(q) || u16(D_MESG) || C || message), followed by Q's checksum.
    function _messageHash(bytes memory pub, bytes memory message, bytes memory sig, uint256 w, uint256 ls)
        private
        pure
        returns (bytes memory)
    {
        bytes32 Q = sha256(abi.encodePacked(bytes16(_b32(pub, 8)), _u32(sig, 0), D_MESG, _b32(sig, 8), message));
        return abi.encodePacked(Q, uint16(_checksum(Q, w, ls)));
    }

    /// RFC 8554 Algorithm 4b: candidate LM-OTS public key.
    function _otsCandidate(
        bytes memory pub,
        bytes memory message,
        bytes memory sig,
        uint256 w,
        uint256 p,
        uint256 ls
    ) private view returns (bytes32) {
        bytes memory qc = _messageHash(pub, message, sig, w, ls);
        // Chain input: I(16) || u32(q) || u16(i) || u8(j) || tmp(32)  = 55 bytes
        bytes memory chain = abi.encodePacked(bytes16(_b32(pub, 8)), _u32(sig, 0), uint16(0), uint8(0), bytes32(0));
        // Kc input: I(16) || u32(q) || u16(D_PBLC) || z[0] .. z[p-1]
        bytes memory zbuf = new bytes(22 + 32 * p);
        assembly ("memory-safe") {
            // I || u32(q) is the first 20 bytes of `chain`; append D_PBLC. Bytes 22..31
            // are overwritten by z[0] below.
            let head := and(mload(add(chain, 32)), not(sub(shl(96, 1), 1)))
            mstore(add(zbuf, 32), or(head, shl(80, 0x8080)))
        }
        uint256 maxJ = (uint256(1) << w) - 1;
        for (uint256 i = 0; i < p; ++i) {
            uint256 a = _coef(qc, i, w);
            bytes32 y = _b32(sig, 40 + 32 * i);
            assembly ("memory-safe") {
                let base := add(chain, 32)
                mstore8(add(base, 20), shr(8, i))
                mstore8(add(base, 21), and(i, 0xff))
                mstore(add(base, 23), y)
                for { let j := a } lt(j, maxJ) { j := add(j, 1) } {
                    mstore8(add(base, 22), j)
                    if iszero(staticcall(gas(), 0x02, base, 55, add(base, 23), 32)) { revert(0, 0) }
                }
                mstore(add(add(zbuf, 32), add(22, mul(32, i))), mload(add(base, 23)))
            }
        }
        return sha256(zbuf);
    }

    /// RFC 8554 Algorithm 6a step 4: climb the Merkle tree from leaf q.
    function _root(bytes16 I, uint256 q, bytes32 kc, bytes memory sig, uint256 pathOffset, uint256 h)
        private
        pure
        returns (bytes32 tmp)
    {
        uint256 node = (uint256(1) << h) + q;
        tmp = sha256(abi.encodePacked(I, uint32(node), D_LEAF, kc));
        for (uint256 i = 0; i < h; ++i) {
            bytes32 sibling = _b32(sig, pathOffset + 32 * i);
            if (node & 1 == 1) {
                tmp = sha256(abi.encodePacked(I, uint32(node >> 1), D_INTR, sibling, tmp));
            } else {
                tmp = sha256(abi.encodePacked(I, uint32(node >> 1), D_INTR, tmp, sibling));
            }
            node >>= 1;
        }
    }

    function _checksum(bytes32 Q, uint256 w, uint256 ls) private pure returns (uint256 sum) {
        uint256 maxC = (uint256(1) << w) - 1;
        uint256 count = 256 / w;
        for (uint256 i = 0; i < count; ++i) {
            uint256 bitPos = i * w; // bit offset from the most significant bit of Q
            uint256 c = (uint256(Q) >> (256 - bitPos - w)) & maxC;
            sum += maxC - c;
        }
        sum <<= ls;
    }

    /// coef(S, i, w) from RFC 8554 Section 3.1.3.
    function _coef(bytes memory s, uint256 i, uint256 w) private pure returns (uint256) {
        uint256 bitPos = i * w;
        uint256 b = uint8(s[bitPos / 8]);
        uint256 shift = 8 - (bitPos % 8) - w;
        return (b >> shift) & ((uint256(1) << w) - 1);
    }

    function _lmsParams(uint32 t) private pure returns (bool, uint256) {
        if (t >= 5 && t <= 9) return (true, 5 * (t - 4));
        return (false, 0);
    }

    function _otsParams(uint32 t) private pure returns (bool, uint256 w, uint256 p, uint256 ls) {
        if (t == 1) return (true, 1, 265, 7);
        if (t == 2) return (true, 2, 133, 6);
        if (t == 3) return (true, 4, 67, 4);
        if (t == 4) return (true, 8, 34, 0);
        return (false, 0, 0, 0);
    }

    /// Caller guarantees off + 4 <= b.length.
    function _u32(bytes memory b, uint256 off) private pure returns (uint32 v) {
        assembly ("memory-safe") {
            v := shr(224, mload(add(add(b, 32), off)))
        }
    }

    /// Caller guarantees off + 32 <= b.length.
    function _b32(bytes memory b, uint256 off) private pure returns (bytes32 v) {
        assembly ("memory-safe") {
            v := mload(add(add(b, 32), off))
        }
    }
}

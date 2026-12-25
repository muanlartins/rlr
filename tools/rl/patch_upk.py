"""Rewrite Rocket League .upk chunk tables to the 24-byte layout UE Viewer 2023 expects.

Rocket League's current packages (licensee version 34) store each compressed
chunk record as three (int64 offset, int32 size) pairs (36 bytes); the third
pair is zero. UE Viewer's Rocket League reader only knows the 24-byte form
(licensee version 22+), so it misreads the table and fails. We decrypt the
header, read the real table, write the 24-byte form in its place and encrypt
the touched blocks again.

Usage: python3 patch_upk.py <in.upk> <out.upk>
"""
import struct
import sys
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

KEY = bytes.fromhex("C7DF6B13252ACC7147BB51C98AD7E34B7FE500B77FA5FAB293E2F24E6B17E779")


def rd_fstring(buf, off):
    (n,) = struct.unpack_from("<i", buf, off)
    off += 4
    if n == 0:
        return "", off
    if n > 0:
        s = buf[off : off + n - 1].decode("latin1")
        return s, off + n
    n = -n
    return buf[off : off + 2 * (n - 1)].decode("utf-16le"), off + 2 * n


def aes_ecb(data, encrypt):
    d = Cipher(algorithms.AES(KEY), modes.ECB()).encryptor() if encrypt else Cipher(
        algorithms.AES(KEY), modes.ECB()
    ).decryptor()
    return d.update(data) + d.finalize()


def parse(path):
    buf = bytearray(open(path, "rb").read())
    tag, verlic = struct.unpack_from("<II", buf, 0)
    if tag != 0x9E2A83C1:
        raise ValueError(f"not a UE3 package: {tag:#x}")
    ver, lic = verlic & 0xFFFF, verlic >> 16
    off = 8
    (headers_size,) = struct.unpack_from("<I", buf, off)
    off += 4
    _, off = rd_fstring(buf, off)  # PackageGroup
    (flags,) = struct.unpack_from("<I", buf, off)
    off += 4
    name_count, name_off, exp_count, exp_off, imp_count, imp_off = struct.unpack_from("<6i", buf, off)
    off += 24 + 4  # DependsOffset
    off += 12 + 4  # f38 f3C f40, unk38
    off += 16  # Guid
    (count,) = struct.unpack_from("<i", buf, off)
    off += 4 + count * 12
    off += 8  # EngineVersion, CookerVersion (int32 each)
    comp_flags, summary_chunks = struct.unpack_from("<2i", buf, off)
    off += 8 + summary_chunks * 16 + 4  # U3unk60
    # Rocket League cooked header block
    (add_count,) = struct.unpack_from("<i", buf, off)
    off += 4
    for _ in range(add_count):
        _, off = rd_fstring(buf, off)
    (num_unknown,) = struct.unpack_from("<i", buf, off)
    off += 4
    for _ in range(num_unknown):
        off += 20
        (arr_n,) = struct.unpack_from("<i", buf, off)
        off += 4 + 4 * arr_n
    garbage, chunk_info_off, last_block = struct.unpack_from("<3i", buf, off)
    return buf, dict(
        ver=ver, lic=lic, headers_size=headers_size, flags=flags, name_off=name_off,
        chunk_info_off=chunk_info_off, garbage=garbage, last_block=last_block,
    )


def patch(src, dst):
    buf, info = parse(src)
    start = info["name_off"]
    end = info["headers_size"]
    rel_size = end - start
    span = (rel_size // 16) * 16  # full blocks we can safely touch
    head = buf[start : start + span]
    # decrypt only the aligned span (AES blocks aligned to EncryptionStart)
    plain = bytearray(aes_ecb(head, False))
    pos = info["chunk_info_off"]
    (n,) = struct.unpack_from("<i", plain, pos)
    # detect 36-byte records: third pair is zero on every entry
    rec36 = pos + 4 + n * 36 <= span
    if rec36:
        pairs = []
        for i in range(n):
            e = plain[pos + 4 + i * 36 : pos + 4 + (i + 1) * 36]
            q1, i1, q2, i2, q3, i3 = struct.unpack("<qiqiqi", e)
            if (q3, i3) != (0, 0):
                rec36 = False
                break
            pairs.append((q1, i1, q2, i2))
    if not rec36:
        # assume already 24-byte; copy unchanged
        print(f"{src}: {n} chunks already 24-byte ({info['ver']}/{info['lic']})")
        open(dst, "wb").write(buf)
        return
    new = bytearray(struct.pack("<i", n))
    for q1, i1, q2, i2 in pairs:
        new += struct.pack("<qiqi", q1, i1, q2, i2)
    # zero the rest of the old table area, write the new one
    old_end = 4 + n * 36
    plain[pos : pos + old_end] = bytes(old_end)
    plain[pos : pos + len(new)] = new
    # re-encrypt blocks covering the table (and only those)
    first_block = (pos // 16) * 16
    last_block = ((pos + len(new) + 15) // 16) * 16
    for b in range(first_block, last_block, 16):
        enc = aes_ecb(bytes(plain[b : b + 16]), True)
        buf[start + b : start + b + 16] = enc
    open(dst, "wb").write(buf)
    print(f"{src}: {n} chunks rewritten 36->24 bytes ({info['ver']}/{info['lic']})")


if __name__ == "__main__":
    patch(sys.argv[1], sys.argv[2])

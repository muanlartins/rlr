"""Minimal reader for Rocket League's encrypted/compressed UE3 .upk packages.

Handles the current licensee version (34): AES-256-ECB encrypted header
blocks aligned to NameOffset, 36-byte chunk table records (3 q+i pairs),
and zlib-compressed chunks with the standard FCompressedChunkHeader.
Also accepts the older 24-byte table layout left by patch_upk.py.
"""
import struct
import zlib
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

KEY = bytes.fromhex("C7DF6B13252ACC7147BB51C98AD7E34B7FE500B77FA5FAB293E2F24E6B17E779")


def rd_fstring(buf, off):
    (n,) = struct.unpack_from("<i", buf, off)
    off += 4
    if n == 0:
        return "", off
    if n > 0:
        return buf[off : off + n - 1].decode("latin1"), off + n
    n = -n
    return buf[off : off + 2 * (n - 1)].decode("utf-16le"), off + 2 * n


class RLUpk:
    def __init__(self, path):
        self.buf = open(path, "rb").read()
        buf = self.buf
        tag, verlic = struct.unpack_from("<II", buf, 0)
        if tag != 0x9E2A83C1:
            raise ValueError(f"not a UE3 package: {tag:#x}")
        self.ver, self.lic = verlic & 0xFFFF, verlic >> 16
        off = 8
        (self.headers_size,) = struct.unpack_from("<I", buf, off)
        off += 4
        self.package_group, off = rd_fstring(buf, off)
        (self.flags,) = struct.unpack_from("<I", buf, off)
        off += 4
        (self.name_count, self.name_off, self.export_count, self.export_off,
         self.import_count, self.import_off) = struct.unpack_from("<6i", buf, off)
        off += 24 + 4 + 12 + 4 + 16
        (gen_count,) = struct.unpack_from("<i", buf, off)
        off += 4 + gen_count * 12 + 8
        self.comp_flags, summary_chunks = struct.unpack_from("<2i", buf, off)
        off += 8 + summary_chunks * 16 + 4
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
        self.garbage, self.chunk_info_off, self.last_block = struct.unpack_from("<3i", buf, off)
        # decrypt header to the end of the chunk table area
        self._decrypt_header()
        self._read_tables()
        self._read_chunks()
        self._cache = {}

    def _aes(self, data, enc=False):
        c = Cipher(algorithms.AES(KEY), modes.ECB())
        op = c.encryptor() if enc else c.decryptor()
        return op.update(data) + op.finalize()

    def _decrypt_header(self):
        buf, start, end = self.buf, self.name_off, self.headers_size
        # blocks aligned to NameOffset; only full blocks that we need
        span = ((end - start) // 16) * 16
        plain = bytearray(self._aes(buf[start : start + span], False))
        # keep the full decrypted prefix up to chunk table
        self.plain = plain

    def _read_tables(self):
        plain = self.plain
        p = 0
        self.names = []
        for _ in range(self.name_count):
            s, p = rd_fstring(plain, p)
            p += 8
            self.names.append(s)
        rel = self.name_off
        def fname(o):
            idx, num = struct.unpack_from("<2i", plain, o)
            s = self.names[idx] if 0 <= idx < len(self.names) else f"?{idx}"
            return s + (f"_{num-1}" if num > 0 else "")
        self.imports = []
        io = self.import_off - rel
        for i in range(self.import_count):
            o = io + i * 28
            cp, cn = fname(o), fname(o + 8)
            (pi,) = struct.unpack_from("<i", plain, o + 16)
            on = fname(o + 20)
            self.imports.append((cp, cn, pi, on))
        self.exports = []
        eo = self.export_off - rel
        pos = eo
        # entries are variable size; parse sequentially
        for i in range(self.export_count):
            o = pos
            ci, si, pi, name_i, name_n, arch = struct.unpack_from("<iiiii i", plain, o)
            o += 24
            flags, flags2, ssize, soff_lo, soff_hi, eflags = struct.unpack_from("<IIiiii", plain, o)
            o += 24
            (noc,) = struct.unpack_from("<i", plain, o); o += 4
            o += noc * 4
            o += 16  # Guid
            o += 4  # U3unk6C
            objname = self.names[name_i] + (f"_{name_n-1}" if name_n > 0 else "")
            self.exports.append(dict(index=i + 1, class_index=ci, super_index=si, package_index=pi,
                                     name=objname, flags=flags, flags2=flags2, size=ssize,
                                     offset=soff_lo, offset_hi=soff_hi, serial_flags=eflags))
            pos = o
        # class names via import table or export
        for e in self.exports:
            e["class"] = self._class_name(e["class_index"])

    def _class_name(self, idx):
        if idx < 0 and -idx - 1 < len(self.imports):
            return self.imports[-idx - 1][3]
        if idx > 0 and idx - 1 < len(self.exports):
            return self.exports[idx - 1]["name"]
        return "?"

    def _read_chunks(self):
        plain = self.plain
        base = self.chunk_info_off
        (n,) = struct.unpack_from("<i", plain, base)
        p = base + 4
        chunks = []
        # detect 36-byte (RL lic 34) vs 24-byte (patched) records
        ok36 = False
        if p + n * 36 <= len(plain):
            ok36 = True
            for i in range(n):
                q1, i1, q2, i2, q3, i3 = struct.unpack_from("<qiqiqi", plain, p + i * 36)
                if (q3, i3) != (0, 0):
                    ok36 = False
                    break
        self.chunks = []
        if ok36:
            for i in range(n):
                uo, us, co, cs, _, _ = struct.unpack_from("<qiqiqi", plain, p + i * 36)
                self.chunks.append((uo, us, co, cs))
        else:
            for i in range(n):
                uo, us, co, cs = struct.unpack_from("<qiqi", plain, p + i * 24)
                self.chunks.append((uo, us, co, cs))

    def _decompress_chunk(self, co, expected_us):
        buf = self.buf
        tag, block_size, sum_comp, sum_uncomp = struct.unpack_from("<IIII", buf, co)
        if tag != 0x9E2A83C1:
            raise ValueError(f"bad chunk header at {co:#x}: {tag:#x}")
        pos = co + 16
        blocks = []
        comp_total = uncomp_total = 0
        while comp_total < sum_comp and uncomp_total < sum_uncomp:
            cs, us = struct.unpack_from("<II", buf, pos); pos += 8
            blocks.append((cs, us))
            comp_total += cs; uncomp_total += us
        out = bytearray()
        data_pos = pos
        for cs, us in blocks:
            raw = buf[data_pos : data_pos + cs]
            data_pos += cs
            if cs == us:
                out += raw
            else:
                out += zlib.decompress(raw)
        return bytes(out)

    def _load_chunk(self, idx):
        if idx in self._cache:
            return self._cache[idx]
        uo, us, co, cs = self.chunks[idx]
        data = self._decompress_chunk(co, us)
        if len(data) < us:
            data += bytes(us - len(data))
        self._cache[idx] = data[:us]
        return self._cache[idx]

    def read(self, pos, size):
        """Read logical uncompressed bytes at [pos, pos+size)."""
        out = bytearray()
        while size > 0:
            if pos < self.chunks[0][0]:
                # raw file region (header); decrypt bytes in [name_off, name_off+chunk_info_off)
                end = min(pos + size, self.chunks[0][0])
                take = end - pos
                if pos >= self.name_off:
                    rel = pos - self.name_off
                    out += self.plain[rel : rel + take]
                else:
                    out += self.buf[pos : pos + take]
                pos = end
                size -= take
                continue
            idx = None
            for i, (uo, us, co, cs) in enumerate(self.chunks):
                if uo <= pos < uo + us:
                    idx = i
                    break
            if idx is None:
                raise ValueError(f"position {pos:#x} not in any chunk")
            uo, us, co, cs = self.chunks[idx]
            data = self._load_chunk(idx)
            off = pos - uo
            take = min(size, us - off)
            out += data[off : off + take]
            pos += take
            size -= take
        return bytes(out)

    def export_data(self, exp):
        return self.read(exp["offset"], exp["size"])

    def find_export(self, name, cls=None):
        for e in self.exports:
            if e["name"] == name and (cls is None or e["class"] == cls):
                return e
        return None


if __name__ == "__main__":
    import sys
    u = RLUpk(sys.argv[1])
    print(f"ver {u.ver}/{u.lic} names {len(u.names)} imports {len(u.imports)} exports {len(u.exports)} chunks {len(u.chunks)}")
    for e in u.exports:
        if e["class"] in ("StaticMesh", "SkeletalMesh", "MaterialInstanceConstant", "Material"):
            print(e["index"], hex(e["offset"]), hex(e["size"]), e["class"], e["name"])


# ---------------------------------------------------------------------------
# UObject tagged properties (UE3, Rocket League licence 29/32/34)
# ---------------------------------------------------------------------------

PROP_TYPES = {
    "ObjectProperty", "StructProperty", "BoolProperty", "ByteProperty", "IntProperty",
    "FloatProperty", "ArrayProperty", "StrProperty", "NameProperty", "VectorProperty",
    "RotatorProperty", "LinearColorProperty", "ColorProperty", "StringProperty",
    "DelegateProperty", "ComponentProperty", "InterfaceProperty", "ClassProperty",
    "FixedArrayProperty", "MapProperty", "MulticastDelegateProperty", "Int64Property",
    "DoubleProperty", "UInt32Property", "IntPointProperty", "QWordProperty", "PointerProperty",
}


def _fname_at(u, d, p):
    idx, num = struct.unpack_from("<2i", d, p)
    if not (0 <= idx < len(u.names)):
        raise ValueError(f"bad name index {idx} at {p:#x}")
    return u.names[idx] + (f"_{num-1}" if num > 0 else ""), p + 8


def parse_props(u, d, start):
    """Parse tagged properties from `start`; returns (dict name -> list of prop tuples, end_pos)."""
    p = start
    out = {}
    while True:
        if p + 8 > len(d):
            raise ValueError("properties ran past end")
        name, p = _fname_at(u, d, p)
        if name == "None":
            return out, p
        typ, p = _fname_at(u, d, p)
        if typ not in PROP_TYPES:
            raise ValueError(f"unknown property type {typ!r} for {name!r} at {p-8:#x}")
        size, arr_index = struct.unpack_from("<2i", d, p)
        p += 8
        extra = None
        if typ == "StructProperty":
            extra, p = _fname_at(u, d, p)
        elif typ == "BoolProperty":
            extra = d[p]
            p += 1
        elif typ == "ByteProperty":
            extra, p = _fname_at(u, d, p)
        if size < 0 or p + size > len(d):
            raise ValueError(f"bad property size {size} for {name} at {p:#x}")
        data = d[p : p + size]
        p += size
        out.setdefault(name, []).append((typ, size, extra, data))


def find_props(u, e):
    """Return (props dict, end) choosing between the 4- and 8-byte object prefixes."""
    d = u.export_data(e)
    best = None
    for start in (4, 8, 0):
        if start + 8 > len(d):
            continue
        try:
            props, end = parse_props(u, d, start)
            if best is None or len(props) > len(best[0]):
                best = (props, end, start)
        except Exception:
            continue
    if best is None:
        return None, 0
    return best[0], best[1]


# ---------------------------------------------------------------------------
# StaticMesh sections
# ---------------------------------------------------------------------------

def mesh_sections(u, exp):
    """Parse a StaticMesh export and return its first LOD's sections."""
    d = u.export_data(exp)
    # UObject prefix + tagged properties
    (props, end) = find_props(u, exp)
    p = end
    p = max(p, 4) + 0  # end already points past the "None" fname
    p += 28  # Bounds (FBoxSphereBounds)
    p += 4   # BodySetup ref
    # kDOP tree (ArVer 868 >= 770)
    p += 24  # FkDOPBounds
    es, n = struct.unpack_from("<2i", d, p); p += 8 + es * n
    es, n = struct.unpack_from("<2i", d, p); p += 8 + es * n
    p += 4  # InternalVersion
    unk_flag, = struct.unpack_from("<i", d, p); p += 4
    if unk_flag:
        raise ValueError("extra LOD not handled")
    n, = struct.unpack_from("<i", d, p); p += 4
    p += n * 7  # f178 array (FStaticMeshUnk5: int + 3 bytes)
    p += 4  # f74
    p += 4  # ArVer>=859 unk
    lods, = struct.unpack_from("<i", d, p); p += 4
    sections = []
    for lod in range(lods):
        flags, count, size = struct.unpack_from("<3i", d, p); p += 12
        if flags & 1:
            p += 8
        else:
            p += size
        nsec, = struct.unpack_from("<i", d, p); p += 4
        for s in range(nsec):
            mat, f10, f14, shadow, first, nfaces, f24, f28, idx = struct.unpack_from("<9i", d, p); p += 36
            n30, = struct.unpack_from("<i", d, p); p += 4 + n30 * 8
            has_ps3 = d[p]; p += 1
            if has_ps3:
                raise ValueError("PS3 data not handled")
            name = None
            if mat > 0 and mat - 1 < len(u.exports):
                name = u.exports[mat - 1]["name"]
            elif mat < 0 and -mat - 1 < len(u.imports):
                name = u.imports[-mat - 1][3]
            sections.append(dict(material_ref=mat, material=name, first_index=first, faces=nfaces, index=idx))
        if lod == 0:
            break
    return sections


# ---------------------------------------------------------------------------
# Component placement extraction
# ---------------------------------------------------------------------------

def ref_name(u, v):
    if v > 0 and v - 1 < len(u.exports):
        e = u.exports[v - 1]
        return e["name"], e["class"], "export"
    if v < 0 and -v - 1 < len(u.imports):
        cp, cn, pi, on = u.imports[-v - 1]
        return on, cn, "import"
    return str(v), "?", "none"


def _vec(props, name, default):
    if name not in props:
        return default
    typ, size, extra, data = props[name][0]
    if size == 12:
        return struct.unpack("<3f", data)
    return default


def _rot(props):
    if "Rotation" not in props:
        return (0, 0, 0)
    typ, size, extra, data = props["Rotation"][0]
    if size == 12:
        return struct.unpack("<3i", data)
    return (0, 0, 0)


def _obj(props, name):
    if name not in props:
        return 0
    typ, size, extra, data = props[name][0]
    if size == 4 and typ == "ObjectProperty":
        return struct.unpack("<i", data)[0]
    return 0


def _refs(props, name):
    if name not in props:
        return []
    typ, size, extra, data = props[name][0]
    if size < 4:
        return []
    cnt, = struct.unpack_from("<i", data, 0)
    if cnt < 0 or 4 + cnt * 4 > size:
        return []
    return list(struct.unpack_from(f"<{cnt}i", data, 4))


def extract_components(u):
    """Return every StaticMeshComponent export as an instance dict."""
    result = []
    for e in u.exports:
        if e["class"] != "StaticMeshComponent":
            continue
        props, end = find_props(u, e)
        if not props:
            continue
        mesh_ref = _obj(props, "StaticMesh")
        mesh_name, mesh_class, _ = ref_name(u, mesh_ref)
        mats = [ref_name(u, v)[0] for v in _refs(props, "Materials")]
        trans = _vec(props, "Translation", (0.0, 0.0, 0.0))
        scale = _vec(props, "Scale3D", (1.0, 1.0, 1.0))
        rot = _rot(props)
        result.append(dict(
            name=e["name"], mesh=mesh_name, mesh_ref=mesh_ref, materials=mats,
            translation=trans, rotation=rot, scale=scale,
        ))
    return result


def collector_members(u):
    """Indices of StaticMeshComponent exports placed by a collection actor or scene actor."""
    members = set()
    for e in u.exports:
        if e["class"] in ("Package", "Texture2D"):
            continue
        props, _ = find_props(u, e)
        if not props:
            continue
        for key in ("StaticMeshComponents", "Components"):
            if key not in props:
                continue
            for ref in _refs(props, key):
                if 1 <= ref <= len(u.exports) and u.exports[ref - 1]["class"] == "StaticMeshComponent":
                    members.add(ref)
    return members


def extract_scene(u):
    """Components of a stadium package with mesh, per-section materials, transform and placement flag."""
    members = collector_members(u)
    comps = extract_components(u)
    for c in comps:
        # match placed membership by export index (component names repeat)
        pass
    out = []
    for e in u.exports:
        if e["class"] != "StaticMeshComponent":
            continue
        props, _ = find_props(u, e)
        if not props:
            continue
        mesh_ref = _obj(props, "StaticMesh")
        mesh_name, mesh_class, _ = ref_name(u, mesh_ref)
        mats = [ref_name(u, v)[0] for v in _refs(props, "Materials")]
        out.append(dict(
            export=e["index"],
            name=e["name"],
            mesh=mesh_name,
            mesh_ref=mesh_ref,
            materials=mats,
            translation=list(_vec(props, "Translation", (0.0, 0.0, 0.0))),
            rotation=list(_rot(props)),
            scale=list(_vec(props, "Scale3D", (1.0, 1.0, 1.0))),
            placed=(e["index"] in members) if members else True,
        ))
    return out

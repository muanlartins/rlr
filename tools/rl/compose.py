"""Compose Rocket League models from UE Viewer exports into source GLBs.

Reads the raw exports (glTF meshes, PNG textures, .mat / .props.txt material
dumps) and writes:
  assets-src/octane.glb   game Octane body + its four OEM wheels
  assets-src/fennec.glb   game Fennec body + its four OEM wheels
  assets-src/ball.glb     game ball
  assets-src/stadium-game.glb  Champions Field from the game (field + out-of-bounds + cage; reference only)
  assets-src/textures/    extra textures used directly by the viewer (paint masks, boost)

The GLBs are intermediate: `pnpm models` (tools/models.mjs) compresses them into
public/models.
"""
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent

TEAMS = {"team1": (0.184, 0.42, 1.0), "team2": (1.0, 0.54, 0.12)}

# ---------------------------------------------------------------------------
# small math helpers (glTF axes: X right/ahead, Y up, Z lateral)
# ---------------------------------------------------------------------------

SWAP = ((1, 0, 0), (0, 0, 1), (0, 1, 0))


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def mat_vec(m, v):
    return [m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2] for i in range(3)]


def det3(m):
    return (
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    )


def inv_transpose3(m):
    d = det3(m)
    cof = [[0.0] * 3 for _ in range(3)]
    for i in range(3):
        for j in range(3):
            a, b = (i + 1) % 3, (i + 2) % 3
            c, e = (j + 1) % 3, (j + 2) % 3
            cof[i][j] = (m[a][c] * m[b][e] - m[a][e] * m[b][c]) / d
    return cof


def normalize(v):
    n = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return [v[0] / n, v[1] / n, v[2] / n] if n > 1e-12 else [0.0, 1.0, 0.0]


def component_matrix(translation, rotation, scale):
    """UE3 component transform -> glTF-space (3x3 matrix, translation) in metres."""
    pitch, yaw, roll = [math.radians(a / 65536.0 * 360.0) for a in rotation]
    sp, cp = math.sin(pitch), math.cos(pitch)
    sy, cy = math.sin(yaw), math.cos(yaw)
    sr, cr = math.sin(roll), math.cos(roll)
    # FRotationMatrix rows are the rotated local axes in UE space
    rows = [
        [cp * cy, cp * sy, sp],
        [sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp],
        [-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp],
    ]
    # world = sum(local_i * row_i) -> matrix with columns = rows
    r_ue = [[rows[j][i] for j in range(3)] for i in range(3)]
    s_ue = [[scale[0], 0, 0], [0, scale[1], 0], [0, 0, scale[2]]]
    r_gltf = mat_mul(mat_mul(SWAP, r_ue), SWAP)
    s_gltf = mat_mul(mat_mul(SWAP, s_ue), SWAP)  # (sx, sz, sy)
    m = mat_mul(r_gltf, s_gltf)
    t = [translation[0] * 0.01, translation[2] * 0.01, translation[1] * 0.01]
    return m, t


# ---------------------------------------------------------------------------
# UE Viewer glTF reader
# ---------------------------------------------------------------------------

class GltfMesh:
    def __init__(self, path):
        self.path = Path(path)
        g = json.loads(self.path.read_text())
        self.g = g
        self.bin = b""
        if g.get("buffers"):
            uri = g["buffers"][0]["uri"]
            self.bin = (self.path.parent / uri).read_bytes()
        self.materials = [m.get("name", "") for m in g.get("materials", [])]

    def accessor(self, idx):
        a = self.g["accessors"][idx]
        bv = self.g["bufferViews"][a["bufferView"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        comp = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}[a["componentType"]]
        ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        import struct
        sz = struct.calcsize(comp)
        stride = bv.get("byteStride", sz * ncomp)
        count = a["count"]
        if stride == sz * ncomp:
            flat = struct.unpack_from(f"<{count * ncomp}{comp}", self.bin, start)
            if ncomp == 1:
                return list(flat)
            return [flat[i : i + ncomp] for i in range(0, len(flat), ncomp)]
        out = []
        for i in range(count):
            vals = struct.unpack_from(f"<{ncomp}{comp}", self.bin, start + i * stride)
            out.append(vals[0] if ncomp == 1 else list(vals))
        return out

    def primitives(self):
        """Yield (material_index, material_name, attrs dict, indices, vertex count)."""
        for mesh in self.g.get("meshes", []):
            for pr in mesh.get("primitives", []):
                attrs = {}
                for k, v in pr["attributes"].items():
                    attrs[k] = self.accessor(v)
                indices = self.accessor(pr["indices"]) if "indices" in pr else list(range(len(attrs["POSITION"])))
                mi = pr.get("material", -1)
                name = self.materials[mi] if 0 <= mi < len(self.materials) else f"material_{mi}"
                yield mi, name, attrs, indices, len(attrs["POSITION"])


def read_raw_mesh(path):
    """Return list of dicts with material index/name and transformed-ready attribute lists."""
    gm = GltfMesh(path)
    out = []
    for mi, name, attrs, indices, n in gm.primitives():
        out.append(dict(
            material_index=mi, material=name,
            positions=attrs.get("POSITION", []),
            normals=attrs.get("NORMAL", []),
            tangents=attrs.get("TANGENT", []),
            uv=attrs.get("TEXCOORD_0", []),
            indices=indices,
        ))
    return out


# ---------------------------------------------------------------------------
# Materials: parse UModel .mat / .props.txt and resolve textures
# ---------------------------------------------------------------------------

def parse_mat(text):
    out = {}
    for line in text.splitlines():
        if "=" in line:
            k, v = line.strip().split("=", 1)
            out[k.strip()] = v.strip()
    return out


def parse_props_text(text):
    params = {}
    for m in re.finditer(r"ParameterValue = Texture2D'([^']*)'\s*\n\s*ParameterName = ([^\r\n]+)", text):
        stem = m.group(1).rsplit(".", 1)[-1]
        params[m.group(2).strip()] = stem
    vecs = {}
    for m in re.finditer(
        r"ParameterValue = \{ R=([^,]+), G=([^,]+), B=([^,]+), A=([^}]+) \}\s*\n\s*ParameterName = ([^\r\n]+)",
        text,
    ):
        vecs[m.group(5).strip()] = tuple(float(m.group(i)) for i in range(1, 5))
    blend = "OPAQUE"
    mb = re.search(r"BlendMode = (\w+)", text)
    if mb:
        if mb.group(1) == "BLEND_Masked":
            blend = "MASK"
        elif mb.group(1) in ("BLEND_Translucent", "BLEND_Additive", "BLEND_Modulate", "BLEND_AlphaComposite"):
            blend = "BLEND"
    double = "TwoSided = true" in text
    return params, vecs, blend, double


class Library:
    def __init__(self, raw_dir):
        self.raw = Path(raw_dir)
        self.textures = {}
        for p in self.raw.rglob("*.png"):
            self.textures.setdefault(p.stem, p)
        self.mats = {}
        for p in self.raw.rglob("*.mat"):
            name = p.stem
            props = p.with_suffix(".props.txt")
            text = props.read_text(encoding="latin1") if props.exists() else ""
            entry = dict(dir=str(p.parent), mat=parse_mat(p.read_text(encoding="latin1")), props_text=text,
                         params={}, vecs={}, blend="OPAQUE", double=False)
            entry["params"], entry["vecs"], entry["blend"], entry["double"] = parse_props_text(text)
            self.mats.setdefault(name, []).append(entry)
        self.tex_queue = {}
        self.tex_dir = REPO / "assets-src" / "tex"

    def texture(self, stem, size=1024, square=False):
        src = self.textures.get(stem)
        if not src:
            return None
        dst = self.tex_dir / f"{stem}.webp"
        self.tex_queue[str(dst)] = dict(src=str(src), dst=str(dst), size=size, quality=84, square=square)
        return dst

    def flush_textures(self):
        if not self.tex_queue:
            return
        manifest = REPO / "assets-src" / "tex-manifest.json"
        manifest.parent.mkdir(parents=True, exist_ok=True)
        manifest.write_text(json.dumps(list(self.tex_queue.values())))
        node = os.environ.get("NODE", "node")
        subprocess.run([node, str(HERE / "tex.mjs"), str(manifest)], check=True, cwd=str(REPO))

    def resolve_material(self, name, tag_hint=None):
        candidates = self.mats.get(name, [])
        entry = None
        if tag_hint:
            for e in candidates:
                if f"/raw/{tag_hint}/" in e["dir"].replace(os.sep, "/"):
                    entry = e
                    break
        if entry is None and candidates:
            entry = candidates[0]
        return entry

    def material_spec(self, name, tag_hint=None):
        entry = self.resolve_material(name, tag_hint)
        spec = dict(
            name=name, diffuse=None, normal=None, base_color=[1, 1, 1, 1],
            metallic=0.05, roughness=0.82, alpha_mode="OPAQUE", alpha_cutoff=0.33,
            double_sided=False, emissive=None, emissive_tex=None,
        )
        if not entry:
            if "Glow" in name or "Fire" in name:
                spec.update(base_color=[1, 0.5, 0.12, 1], emissive=[1.0, 0.45, 0.1], alpha_mode="BLEND")
            elif "Fog" in name:
                spec.update(base_color=[0.1, 0.14, 0.2, 1], alpha_mode="BLEND")
            else:
                spec.update(base_color=[0.25, 0.27, 0.3, 1])
            return spec
        mat, params, vecs = entry["mat"], entry["params"], entry["vecs"]
        diff = None
        for key in ("Diffuse", "Mask", "FieldSkin", "FieldSkinUnfiltered", "Texture"):
            if key in params:
                diff = params[key]
                break
        if not diff:
            diff = mat.get("Diffuse")
        if not diff:
            for k, v in mat.items():
                if k.startswith("Other[") and not re.search(r"(_N$|_Normal$|Pack$|_M$|LightMap|Curvature)", v):
                    diff = v
                    break
        if not diff:
            for k, v in mat.items():
                if k.startswith("Other["):
                    diff = v
                    break
        normal = params.get("Normal") or mat.get("Normal")
        # drop obvious non-diffuse picks
        if diff and re.search(r"(_N$|_Normal$|Pack$|Blank_N$)", diff) and "D" not in diff:
            diff_fallback = None
            for k, v in mat.items():
                if k.startswith("Other[") and not re.search(r"(_N$|_Normal$|Pack$|Blank_N$)", v):
                    diff_fallback = v
                    break
            if diff_fallback:
                diff = diff_fallback
        if "ForceField_HexGage" in name:
            diff, normal = "ForcefieldHex", None
        if name == "MIC_Field_Jade":
            dc = vecs.get("DiffuseColor")
            if dc:
                spec["base_color"] = [dc[0], dc[1], dc[2], 1]
        spec["diffuse"] = self.texture(diff) if diff else None
        spec["normal"] = self.texture(normal) if normal else None
        spec["alpha_mode"] = entry["blend"]
        spec["double_sided"] = entry["double"]
        if entry["blend"] == "BLEND" and not re.search(r"ForceField", name):
            spec["roughness"] = 0.4
        if re.search(r"Gold|Trim|Metal|Chrome|Steel|Silver|Bronze", name):
            spec["metallic"] = 0.75
            spec["roughness"] = 0.35
        elif re.search(r"Jade|Stone|Bricks|Wood|Rock|Moss|Grass|Turf|Mud|Pebble|Tofu|Chalk|Plaster|Wood", name):
            spec["roughness"] = 0.9
            spec["metallic"] = 0.02
        if re.search(r"Glow|LightCone|TrimLight|Lantern|Neon|Emissive|Flare|Fire", name) or name == "Glow":
            spec["emissive"] = [1.0, 1.0, 1.0]
            spec["roughness"] = 0.5
        # team coloured materials with no diffuse texture
        if not diff:
            if "Team1" in name:
                spec["base_color"] = [*TEAMS["team1"], 1]
            elif "Team2" in name:
                spec["base_color"] = [*TEAMS["team2"], 1]
            elif "TeamColor" in name:
                spec["base_color"] = [0.3, 0.32, 0.36, 1]
                spec["metallic"] = 0.7
                spec["roughness"] = 0.35
        if name == "CrowdFlag_MIC" or "Crowd_V4" in name:
            spec["alpha_mode"] = "MASK"
        return spec


# ---------------------------------------------------------------------------
# GLB writer
# ---------------------------------------------------------------------------

class GlbBuilder:
    def __init__(self, lib):
        self.lib = lib
        self.bin = bytearray()
        self.views = []
        self.accessors = []
        self.materials = []
        self.material_index = {}
        self.textures = []
        self.texture_index = {}
        self.images = []
        self.image_index = {}
        self.samplers = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
        self.meshes = []
        self.nodes = []
        self.specs = {}

    def add_view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        offset = len(self.bin)
        self.bin += data
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target:
            view["target"] = target
        self.views.append(view)
        return len(self.views) - 1

    def add_image(self, path):
        key = str(path)
        if key in self.image_index:
            return self.image_index[key]
        data = Path(path).read_bytes()
        view = self.add_view(data)
        self.images.append({"bufferView": view, "mimeType": "image/webp", "name": Path(path).stem})
        idx = len(self.images) - 1
        self.image_index[key] = idx
        return idx

    def add_texture(self, path):
        key = str(path)
        if key in self.texture_index:
            return self.texture_index[key]
        img = self.add_image(path)
        self.textures.append({"source": img, "sampler": 0})
        idx = len(self.textures) - 1
        self.texture_index[key] = idx
        return idx

    def add_material(self, spec):
        name = spec["name"]
        if name in self.material_index:
            return self.material_index[name]
        mat = {
            "name": name,
            "pbrMetallicRoughness": {
                "baseColorFactor": list(spec["base_color"]),
                "metallicFactor": spec["metallic"],
                "roughnessFactor": spec["roughness"],
            },
        }
        if spec.get("diffuse"):
            mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": self.add_texture(spec["diffuse"])}
        if spec.get("normal"):
            mat["normalTexture"] = {"index": self.add_texture(spec["normal"])}
        if spec.get("emissive_tex"):
            mat["emissiveTexture"] = {"index": self.add_texture(spec["emissive_tex"])}
        if spec.get("emissive"):
            mat["emissiveFactor"] = list(spec["emissive"])
        if spec.get("alpha_mode") == "MASK":
            mat["alphaMode"] = "MASK"
            mat["alphaCutoff"] = spec.get("alpha_cutoff", 0.33)
        elif spec.get("alpha_mode") == "BLEND":
            mat["alphaMode"] = "BLEND"
            mat["pbrMetallicRoughness"]["baseColorFactor"][3] = spec.get("opacity", 0.75)
        if spec.get("double_sided"):
            mat["doubleSided"] = True
        self.materials.append(mat)
        idx = len(self.materials) - 1
        self.material_index[name] = idx
        self.specs[name] = spec
        return idx

    def _attr_accessor(self, values, comps, fmt="f", target=34962, norm=False, minmax=False):
        import array
        flat = []
        for v in values:
            if comps == 1:
                flat.append(v)
            else:
                flat.extend(v)
        arr = array.array(fmt, flat)
        acc = {
            "bufferView": self.add_view(arr.tobytes(), target),
            "componentType": {"f": 5126, "I": 5125, "H": 5123}[fmt],
            "count": len(values),
            "type": {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}[comps],
        }
        if minmax:
            mins = [min(v[i] for v in values) for i in range(comps)]
            maxs = [max(v[i] for v in values) for i in range(comps)]
            acc["min"] = [float(x) for x in mins]
            acc["max"] = [float(x) for x in maxs]
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def add_primitive(self, prim):
        """prim: material spec/name, positions, normals, tangents, uv, indices"""
        mat_idx = self.add_material(prim["spec"])
        attrs = {"POSITION": self._attr_accessor(prim["positions"], 3, minmax=True)}
        if prim.get("normals"):
            attrs["NORMAL"] = self._attr_accessor(prim["normals"], 3)
        if prim.get("tangents"):
            attrs["TANGENT"] = self._attr_accessor(prim["tangents"], 4)
        if prim.get("uv"):
            attrs["UV"] = self._attr_accessor(prim["uv"], 2)
        attrs = {("TEXCOORD_0" if k == "UV" else k): v for k, v in attrs.items()}
        idx = prim["indices"]
        max_i = max(idx) if idx else 0
        if max_i < 65535:
            acc = self._attr_accessor(idx, 1, "H", 34963)
        else:
            acc = self._attr_accessor(idx, 1, "I", 34963)
        return {"attributes": attrs, "indices": acc, "material": mat_idx, "mode": 4}

    def add_mesh(self, name, prims):
        mesh = {"name": name, "primitives": [self.add_primitive(p) for p in prims]}
        self.meshes.append(mesh)
        return len(self.meshes) - 1

    def add_node(self, node):
        self.nodes.append(node)
        return len(self.nodes) - 1

    def write(self, out_path, scene_nodes):
        import struct
        gltf = {
            "asset": {"version": "2.0", "generator": "RLR extract"},
            "scene": 0,
            "scenes": [{"nodes": scene_nodes}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "accessors": self.accessors,
            "bufferViews": self.views,
            "buffers": [{"byteLength": len(self.bin)}],
        }
        if self.images:
            gltf["images"] = self.images
            gltf["textures"] = self.textures
            gltf["samplers"] = self.samplers
        json_bytes = json.dumps(gltf, separators=(",", ":")).encode()
        while len(json_bytes) % 4:
            json_bytes += b" "
        bin_bytes = bytes(self.bin)
        while len(bin_bytes) % 4:
            bin_bytes += b"\0"
        total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
        out = bytearray()
        out += struct.pack("<4sII", b"glTF", 2, total)
        out += struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
        out += struct.pack("<I4s", len(bin_bytes), b"BIN\0") + bin_bytes
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        Path(out_path).write_bytes(out)
        print(f"wrote {out_path} ({len(out)/1e6:.1f} MB, {len(self.meshes)} meshes, {len(self.materials)} materials)")


# ---------------------------------------------------------------------------
# Car assembly
# ---------------------------------------------------------------------------

WHEEL_JOINTS = {
    "octane": {
        "FL": [0.512805, -0.0597168, -0.24822],
        "FR": [0.512805, -0.0597168, 0.244726],
        "BL": [-0.343206, -0.0431982, -0.26595],
        "BR": [-0.343206, -0.0431982, 0.26595],
    },
    "fennec": {
        "FL": [0.531952, -0.061244, -0.237132],
        "FR": [0.531952, -0.061244, 0.237133],
        "BL": [-0.353402, -0.0614484, -0.22655],
        "BR": [-0.353402, -0.0614484, 0.22655],
    },
}

WHEEL_RADIUS_SCALE = 1.0


def car_material_specs(lib, kind):
    if kind == "octane":
        return {
            "MIC_Body_Octane": dict(name="MIC_Body_Octane", diffuse=lib.texture("Pepe_Body_D", 2048),
                                    normal=lib.texture("Blank_N", 1024), base_color=[1, 1, 1, 1],
                                    metallic=0.05, roughness=0.55, alpha_mode="OPAQUE", double_sided=False),
            "OctaneChassis_MIC": dict(name="OctaneChassis_MIC", diffuse=lib.texture("Chasis_Pepe_D", 2048),
                                      normal=lib.texture("Chasis_Pepe_N", 1024), emissive_tex=lib.texture("Pepe_Parts_RGB", 1024),
                                      base_color=[1, 1, 1, 1], emissive=[1, 1, 1], metallic=0.55, roughness=0.45,
                                      alpha_mode="OPAQUE", double_sided=False),
        }
    return {
        "MIC_Body_Feline": dict(name="MIC_Body_Feline", diffuse=lib.texture("Feline_Body_D", 2048),
                                normal=lib.texture("Blank_N", 1024), base_color=[1, 1, 1, 1],
                                metallic=0.05, roughness=0.55, alpha_mode="OPAQUE", double_sided=False),
        "MIC_Chassis_Feline": dict(name="MIC_Chassis_Feline", diffuse=lib.texture("Feline_Chassis_D", 2048),
                                   normal=lib.texture("Feline_Chassis_N", 1024), emissive_tex=lib.texture("Feline_Chassis_RGB", 1024),
                                   base_color=[1, 1, 1, 1], emissive=[1, 1, 1], metallic=0.55, roughness=0.45,
                                   alpha_mode="OPAQUE", double_sided=False),
        "MIC_Feline_Windshield": dict(name="MIC_Feline_Windshield", base_color=[0.015, 0.02, 0.03, 1],
                                      metallic=0.3, roughness=0.06, alpha_mode="BLEND", opacity=0.72,
                                      double_sided=True),
        "MAT_Glass_Squash": dict(name="MAT_Glass_Squash", base_color=[0.04, 0.05, 0.07, 1],
                                 metallic=0.2, roughness=0.1, alpha_mode="BLEND", opacity=0.8, double_sided=True),
        "FELINE_MIC": dict(name="FELINE_MIC", diffuse=lib.texture("AI_Lights_RGB_T", 1024),
                           emissive_tex=lib.texture("AI_Lights_RGB_T", 1024), base_color=[1, 1, 1, 1],
                           emissive=[1, 1, 1], metallic=0.2, roughness=0.3, alpha_mode="OPAQUE", double_sided=False),
        "MIC_Feline_RearLights": dict(name="MIC_Feline_RearLights", diffuse=lib.texture("T_Feline_RearLight_D", 1024),
                                      base_color=[1, 1, 1, 1], emissive=[1.0, 0.06, 0.03],
                                      metallic=0.1, roughness=0.3, alpha_mode="OPAQUE", double_sided=False),
    }


def build_car(lib, kind, out_path):
    raw = lib.raw
    if kind == "octane":
        tag_dir = raw / "octane"
        body_gltf = tag_dir / "Body_Octane_SF" / "SkeletalMesh3" / "Body_Octane_PremiumSkin_SK.gltf"
        body_name = "Body_Octane"
    else:
        tag_dir = raw / "fennec"
        body_gltf = tag_dir / "body_feline_SF" / "SkeletalMesh3" / "Body_Feline_01.gltf"
        body_name = "Body_Feline"
    wheel_gltf = raw / "wheel" / "Startup" / "StaticMesh3" / "WHEEL_Star_SM.gltf"
    wheel_mesh = read_raw_mesh(wheel_gltf)[0]
    body_mesh = read_raw_mesh(body_gltf)
    specs = car_material_specs(lib, kind)
    wheel_spec = dict(name="Wheel_OEM_MIC", diffuse=lib.texture("OEM_D", 2048), normal=lib.texture("OEM_N", 1024),
                      base_color=[1, 1, 1, 1], metallic=0.45, roughness=0.45, alpha_mode="OPAQUE",
                      double_sided=False)
    lib.flush_textures()
    gb = GlbBuilder(lib)
    prims = []
    for p in body_mesh:
        spec = specs.get(p["material"])
        if spec is None:
            spec = lib.material_spec(p["material"], kind)
        prims.append(dict(spec=spec, positions=p["positions"], normals=p["normals"],
                          tangents=p["tangents"], uv=p["uv"], indices=p["indices"]))
    body_mesh_idx = gb.add_mesh(body_name, prims)
    wheel_prim = dict(spec=wheel_spec, positions=wheel_mesh["positions"], normals=wheel_mesh["normals"],
                      tangents=wheel_mesh["tangents"], uv=wheel_mesh["uv"], indices=wheel_mesh["indices"])
    wheel_mesh_idx = gb.add_mesh("OEM_Wheel", [wheel_prim])
    body_node = gb.add_node({"name": body_name, "mesh": body_mesh_idx})
    nodes = [body_node]
    for corner, pos in WHEEL_JOINTS[kind].items():
        nodes.append(gb.add_node({
            "name": f"Wheel - {corner} ({kind.capitalize()})",
            "mesh": wheel_mesh_idx,
            "translation": [p * WHEEL_RADIUS_SCALE for p in pos],
        }))
    gb.write(out_path, nodes)
    return gb


# ---------------------------------------------------------------------------
# Ball assembly
# ---------------------------------------------------------------------------

def build_ball(lib, out_path):
    gltf = lib.raw / "ball" / "GameInfo_Soccar_SF" / "StaticMesh3" / "Ball_DefaultBall00.gltf"
    mesh = read_raw_mesh(gltf)[0]
    spec = dict(name="MAT_Ball_V3", diffuse=lib.texture("Ball_Default00_D", 2048),
                normal=lib.texture("Ball_Default00_N", 1024), base_color=[1, 1, 1, 1],
                metallic=0.15, roughness=0.5, alpha_mode="OPAQUE", double_sided=False)
    lib.flush_textures()
    gb = GlbBuilder(lib)
    mi = gb.add_mesh("Ball", [dict(spec=spec, positions=mesh["positions"], normals=mesh["normals"],
                                   tangents=mesh["tangents"], uv=mesh["uv"], indices=mesh["indices"])])
    node = gb.add_node({"name": "Ball", "mesh": mi})
    gb.write(out_path, [node])
    return gb


# ---------------------------------------------------------------------------
# Stadium assembly
# ---------------------------------------------------------------------------

def transform_raw(prim, m, t, acc):
    """Append a transformed raw primitive into an accumulation bucket."""
    det = det3(m)
    flip = det < 0
    pos_src, nor_src = prim["positions"], prim["normals"]
    tan_src, uv_src = prim["tangents"], prim["uv"]
    base = len(acc["positions"])
    m00, m01, m02 = m[0]
    m10, m11, m12 = m[1]
    m20, m21, m22 = m[2]
    tx, ty, tz = t
    for p in pos_src:
        x, y, z = p
        acc["positions"].append((m00 * x + m01 * y + m02 * z + tx,
                                 m10 * x + m11 * y + m12 * z + ty,
                                 m20 * x + m21 * y + m22 * z + tz))
    if nor_src:
        nm = inv_transpose3(m)
        a00, a01, a02 = nm[0]
        a10, a11, a12 = nm[1]
        a20, a21, a22 = nm[2]
        for n in nor_src:
            x, y, z = n
            acc["normals"].append(tuple(normalize((a00 * x + a01 * y + a02 * z,
                                                   a10 * x + a11 * y + a12 * z,
                                                   a20 * x + a21 * y + a22 * z))))
    if tan_src:
        for tg in tan_src:
            x, y, z, w = tg
            n = normalize((m00 * x + m01 * y + m02 * z,
                           m10 * x + m11 * y + m12 * z,
                           m20 * x + m21 * y + m22 * z))
            acc["tangents"].append((n[0], n[1], n[2], -w if flip else w))
    if uv_src:
        acc["uv"].extend(uv_src)
    idx = prim["indices"]
    if flip:
        for i in range(0, len(idx), 3):
            acc["indices"].extend((base + idx[i], base + idx[i + 2], base + idx[i + 1]))
    else:
        for i in idx:
            acc["indices"].append(base + i)


def build_stadium(lib, out_path):
    raw = lib.raw
    buckets = {}  # material name -> accum
    mesh_cache = {}
    raw_mesh_cache = {}

    def get_raw_mesh(tag, pkg_dir, mesh_name):
        key = (tag, mesh_name)
        if key in raw_mesh_cache:
            return raw_mesh_cache[key]
        p = raw / tag / pkg_dir / "StaticMesh3" / f"{mesh_name}.gltf"
        res = read_raw_mesh(p) if p.exists() else None
        raw_mesh_cache[key] = res
        return res

    def accumulate(tag, pkg_dir, comp, override=None):
        meshes = get_raw_mesh(tag, pkg_dir, comp["mesh"])
        if not meshes:
            return
        m, t = component_matrix(comp["translation"], comp["rotation"], comp["scale"])
        mats = comp["materials"]
        for i, prim in enumerate(meshes):
            mat_name = None
            if override and i < len(override):
                mat_name = override[i]
            elif i < len(mats) and mats[i]:
                mat_name = mats[i]
            elif prim["material"] and not prim["material"].startswith("dummy"):
                mat_name = prim["material"]
            else:
                mat_name = mats[0] if mats else "Unknown"
            acc = buckets.get(mat_name)
            if acc is None:
                acc = buckets[mat_name] = dict(positions=[], normals=[], tangents=[], uv=[], indices=[])
            transform_raw(prim, m, t, acc)

    configs = [("field", "CHN_Stadium_Field"), ("oob", "CHN_Stadium_OOB"), ("cage", "CHN_Stadium_Cage")]
    for tag, pkg_dir in configs:
        data = json.loads((raw / tag / "components.json").read_text())
        comps = data["components"]
        if tag == "cage":
            # the four FFCage_Full components sit at identity in a DynamicMeshActor;
            # the mesh is a quarter of the cage, mirrored to cover the pitch.
            cage_mats = next((c["materials"] for c in comps if c["mesh"] == "CHN_FFCage_Full"), ["ForceField_HexGage_MIC"])
            for sx, sz in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
                accumulate(tag, pkg_dir, dict(
                    mesh="CHN_FFCage_Full", materials=cage_mats,
                    translation=[0, 0, 0], rotation=[0, 0, 0], scale=[sx, 1, sz],
                ))
        for comp in comps:
            if comp.get("mesh") == "CHN_FFCage_Full":
                continue  # handled by the mirrored quarter above
            if not comp.get("placed"):
                continue
            accumulate(tag, pkg_dir, comp)

    resolved = []
    for name, acc in buckets.items():
        if not acc["positions"]:
            continue
        resolved.append((name, acc, lib.material_spec(name, None)))
    lib.flush_textures()
    gb = GlbBuilder(lib)
    prims = []
    total_v = 0
    for name, acc, spec in resolved:
        prims.append(dict(spec=spec, positions=acc["positions"], normals=acc["normals"],
                          tangents=acc["tangents"], uv=acc["uv"], indices=acc["indices"]))
        total_v += len(acc["positions"])
    print(f"stadium: {len(prims)} materials, {total_v} vertices")
    mi = gb.add_mesh("Stadium", prims)
    node = gb.add_node({"name": "Stadium", "mesh": mi})
    gb.write(out_path, [node])
    return gb


# ---------------------------------------------------------------------------
# Extra textures used by the viewer
# ---------------------------------------------------------------------------

def extras(lib, out=None):
    out = Path(out) if out else REPO / "assets-src" / "textures"
    out.mkdir(parents=True, exist_ok=True)
    mapping = {
        "octane_mask": ("Pepe_Body_BlankSkin", 2048),
        "fennec_mask": ("Feline_Body_BS", 2048),
        "boost_cloud": ("CloudDistort_T", 1024),
    }
    for dst, (src, size) in mapping.items():
        p = lib.texture(src, size=size)
        if p:
            lib.tex_queue[str(out / f"{dst}.webp")] = dict(
                src=str(lib.textures[src]), dst=str(out / f"{dst}.webp"), size=size, quality=90)


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default=str(REPO / "assets-src" / "raw"))
    ap.add_argument("--out", default=str(REPO / "assets-src"))
    ap.add_argument("--only", default="all")
    args = ap.parse_args()
    lib = Library(args.raw)
    out = Path(args.out)
    if args.only in ("all", "cars"):
        build_car(lib, "octane", out / "octane.glb")
        build_car(lib, "fennec", out / "fennec.glb")
    if args.only in ("all", "ball"):
        build_ball(lib, out / "ball.glb")
    if args.only == "stadium":
        build_stadium(lib, out / "stadium.glb")
    extras(lib)
    lib.flush_textures()


if __name__ == "__main__":
    main()

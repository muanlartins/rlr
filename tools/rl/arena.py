"""Assemble Champions Field (Day) from Rocket League's own CS_Day packages.

The map is spread over six packages: the main level (`CS_Day_P`: field goals,
boost pads, screens, sky), the grass and pitch walls (`CS_Day_Field`), the
grounds, the tunnel and flags (`CS_Day_Lights`), the out-of-bounds and stands
(`CS_Day_OOB`, `CS_Day_OOB2`). `rlupk.py` gives the placed components; UE
Viewer's glTF exports give the meshes; this module merges them by material and
gives each material a look the browser can render. Many of the game's arena
materials are shader masks (RGB masks, team-coloured glows) rather than plain
diffuse textures, so the looks below are tuned against the game's own frames.

The baked helper textures (trim base/glow masks, crowd sprite) are written by
tools/rl/arena_bake.mjs before this runs (`extract.py --arena` calls both).
"""
import json
import math
from pathlib import Path

import compose

# (raw export tag, package directory name)
CONFIGS = [
    ("cs_p", "CS_Day_P"),
    ("cs_field", "CS_Day_Field"),
    ("cs_grounds", "CS_Day_Grounds"),
    ("cs_lights", "CS_Day_Lights"),
    ("cs_oob", "CS_Day_OOB"),
    ("cs_oob2", "CS_Day_OOB2"),
]

# Helpers that are not part of the visible stadium: collision volumes, particle
# sprites, the giant sky/cloud planes (the viewer draws its own sky), fog
# sheets, ad-screen fog, scenery thousands of metres away, and the boost pads
# the replay already draws from the physics.
SKIP_MESH = {
    "0", "Circle_Sprite", "Body_OctaneWheels_SM", "CloudPlane", "SkyDome01", "Plane32768", "Plane",
    "BigScreen_Shades", "CS_FieldFog_Day_01", "FogCylinder",
    "FieldSpotLights_Team1_Combined", "FieldSpotLights_Team2_Combined",
    "City_OOB_A", "CityGround_01", "WavyFlagPatch",
    "CS_FieldGlow_01", "CS_StadiumLightBar", "BoostPads_01_Combined", "BoostPads_02_Combined",
    "BoostPads_03_Combined", "BoostPad_Large",
}
SKIP_MAT = {"Collision_Mat", "NetGlow_MAT", "CrowdFlag_Mat", "CS_Field_Hexagons_Mat"}

# The pitch turf: its mesh carries 8-17 cm blades; flatten them to ~2-4 cm so wheels sit on the turf, not in it.
GRASS_MATS = {
    "CS_GroomedGrass_Team1_MIC", "CS_GroomedGrass_Team2_MIC", "CS_Grass_Base_MIC",
    "CS_Grass_LOD_Team1_MIC", "CS_Grass_LOD_Team2_MIC",
}
GRASS_RELIEF = 0.22

CROWD_TEAMS = (("CS_Crowd_Final_01", 1), ("CS_Crowd_Final_02", 0))
# The crowd card clouds are authored at 1/2.52 of the level's scale (the unplaced actor is spawned by the crowd logic,
# so its transform isn't in the placements): fitted against CS_Stairs_Mat's steps, 2.52 seats every card on them.
CROWD_SCALE = 2.52
# LED ad ribbons (CS_SeparatedAds in CS_Day_OOB2, whose placement comes from the placed fog-sheet twin in CS_Day_P):
# the ad texture sheet (Advert_Strip_PC: 4 columns x 2 rows of panels) is mapped onto each ribbon: u scale per ribbon and
# one row (v * 0.5 + offset).
AD_SCREENS = {
    "TC_AdScreen_MIC": (0.5, 0.5, 0.0),
    "TC_AdScreen_02_MIC": (1.0, 0.5, 0.5),
    "TC_AdScreen_03_MIC": (0.5, 0.5, 0.0),
    "TC_AdScreen_04_MIC": (1.0, 0.5, 0.5),
}
CROWD_PALETTE = [
    (0.16, 0.42, 1.0), (1.0, 0.48, 0.14), (0.95, 0.95, 1.0), (1.0, 0.8, 0.25),
    (0.9, 0.22, 0.18), (0.16, 0.82, 0.85), (0.56, 0.32, 0.9), (0.35, 0.78, 0.35),
]


class ArenaBuilder:
    def __init__(self, lib):
        self.lib = lib
        self.raw = Path(lib.raw)
        self.tex_dir = Path(lib.tex_dir)
        self.pkg_dirs = dict(CONFIGS)
        self.tags = [t for t, _ in CONFIGS]
        self._mesh_cache = {}

    # -- textures ---------------------------------------------------------
    def find_texture(self, tag, stem):
        """Find `<stem>.png` in the package's export first, then the other arena packages, then anywhere."""
        if not stem:
            return None
        order = ([tag] if tag else []) + [t for t in self.tags if t != tag] + [
            p.name for p in self.raw.iterdir() if p.is_dir() and p.name not in self.tags
        ]
        for t in order:
            for p in (self.raw / t).rglob(stem + ".png"):
                return p, t
        return None

    def queue_texture(self, stem, tag=None, size=1024, square=False):
        if not stem:
            return None
        hit = self.find_texture(tag, stem)
        if not hit:
            return None
        src, found_tag = hit
        # The tags prefix the file name: the CHN packages and older exports have
        # textures with the same stems but different images.
        dst = self.tex_dir / f"{found_tag}__{stem}.webp"
        self.lib.tex_queue[str(dst)] = dict(src=str(src), dst=str(dst), size=size, quality=86, square=square, dropAlpha=True)
        return dst

    def queue_extra(self, dst_name, stem, tag="cs_field", size=1024, **opts):
        """Queue a texture the viewer reads directly (like the grass pattern loaded by scene/champions.tsx)."""
        hit = self.find_texture(tag, stem)
        if not hit:
            return None
        src, _ = hit
        dst = self.tex_dir.parent / "textures" / dst_name
        self.lib.tex_queue[str(dst)] = dict(src=str(src), dst=str(dst), size=size, quality=90, **opts)
        return dst

    # -- materials --------------------------------------------------------
    def material_spec(self, tag, name):
        entry = self.lib.resolve_material(name, tag)
        props = entry["params"] if entry else {}
        vecs = entry["vecs"] if entry else {}
        mat = entry["mat"] if entry else {}
        diff = None
        for key in ("Diffuse", "FieldSkin", "BaseColor", "Texture"):
            if key in props:
                diff = props[key]
                break
        if not diff:
            for k, v in mat.items():
                if k.startswith("Other[") and not any(x in v for x in ("_N", "Normal", "Pack", "_M", "Mask", "LightMap", "Curvature")):
                    diff = v
                    break
        if not diff:
            diff = mat.get("Diffuse")
        norm = props.get("Normal") or mat.get("Normal")
        if diff and any(diff.endswith(suf) for suf in ("_N", "_Normal")):
            diff = None
        spec = dict(
            name=name, diffuse=self.queue_texture(diff, tag), normal=self.queue_texture(norm, tag),
            base_color=[1, 1, 1, 1], metallic=0.1, roughness=0.7, alpha_mode="OPAQUE",
            alpha_cutoff=0.4, double_sided=False, emissive=None, emissive_tex=None,
        )
        baked_base = self.tex_dir / "cs_trim01_base.webp"
        baked_emit = self.tex_dir / "cs_trim01_emit.webp"

        if name in ("CS_GroomedGrass_Team1_MIC", "CS_GroomedGrass_Team2_MIC", "CS_Grass_Base_MIC",
                    "CS_Grass_LOD_Team1_MIC", "CS_Grass_LOD_Team2_MIC"):
            # The pitch: the game's half-field pattern (RGB = mown turf and lines, A = team paint mask) mapped in
            # world space, plus a tiled blade normal map, all composed in scene/champions.tsx; no plain textures here.
            self.queue_extra("grass_pattern.webp", "CS_FieldGrassPattern_Half_D", size=2048, dropAlpha=True)
            self.queue_extra("grass_mask.webp", "CS_FieldGrassPattern_Half_D", size=2048, alphaOnly=True)
            self.queue_extra("grass_blades.webp", "GrassStrip_Quarter_N", size=256, dropAlpha=True)
            self.queue_extra("grass_grain.webp", "RockyDirt_N", size=512, dropAlpha=True)
            self.queue_extra("grass_grain_mask.webp", "RockyDirt_N", size=512, alphaOnly=True)
            self.queue_extra("grass_light.webp", "CS_Day_GrassLightMap_02", size=1024, dropAlpha=True)
            spec.update(diffuse=None, normal=None, roughness=0.92, metallic=0.0, base_color=[1, 1, 1, 1])
        elif name in ("MIC_CS_Trim01", "MIC_CS_Trim01_NoGlow", "MIC_CS_Trim01_LessGlow", "MIC_CS_GC_Trim01"):
            # RGB mask baked into a shaded metal base + a greyscale glow mask tinted by team side in the viewer.
            spec.update(diffuse=baked_base, normal=self.queue_texture(norm, tag), base_color=[1, 1, 1, 1],
                        metallic=0.45, roughness=0.42)
            if name != "MIC_CS_Trim01_NoGlow":
                spec.update(emissive_tex=baked_emit, emissive=[1, 1, 1])
        elif name == "MIC_CS_GC_FloorPanel_00":
            spec.update(diffuse=None, normal=None, base_color=[0.52, 0.56, 0.66, 1], metallic=0.35, roughness=0.5)
        elif name == "CS_TentFabric_Mat":
            spec.update(diffuse=self.queue_texture("CS_TentFabric_D", "cs_oob2"), base_color=[0.72, 0.75, 0.8, 1],
                        metallic=0.1, roughness=0.8)
        elif name == "MIC_CS_Trim02":
            spec.update(diffuse=None, base_color=[0.34, 0.37, 0.44, 1], metallic=0.5, roughness=0.42)
        elif name == "MIC_CS_Trim02_Brushed":
            spec.update(diffuse=None, base_color=[0.28, 0.31, 0.38, 1], metallic=0.65, roughness=0.36)
        elif name.startswith("MAT_CS_Trim02"):
            spec.update(diffuse=None, base_color=[0.28, 0.31, 0.37, 1], metallic=0.5, roughness=0.45)
        elif name == "CS_Stairs_Mat":
            # The terraced seating: Stairs_Pack is a shading mask (risers dark, step edges bright, seat accents in B),
            # baked into a dark blue-grey base by arena_bake.mjs.
            spec.update(diffuse=self.tex_dir / "cs_stairs_base.webp", normal=self.queue_texture(norm, tag),
                        base_color=[1, 1, 1, 1], metallic=0.05, roughness=0.8)
        elif name.startswith("TC_FieldTrimGlow") or name.startswith("TC_AdTrimGlow"):
            # LED strips: Projectile_Mask_T is the pattern (or a plain tinted strip); the viewer tints it blue or orange
            # by half.
            if name == "TC_AdTrimGlow_MIC":
                spec.update(diffuse=None, base_color=[0.08, 0.1, 0.16, 1], emissive=[1, 1, 1], roughness=0.4, metallic=0.1)
            else:
                spec.update(diffuse=None, base_color=[0.1, 0.15, 0.25, 1], emissive=[1, 1, 1],
                            emissive_tex=self.queue_texture("Projectile_Mask_T"), roughness=0.4, metallic=0.2)
        elif name in AD_SCREENS:
            # The LED ad ribbons' panels (ROCKET LEAGUE / PSYONIX on honeycomb blue); emissive so they read as lit screens.
            ad = self.queue_texture("Advert_Strip_PC", tag, size=2048)
            spec.update(diffuse=ad, normal=None, emissive_tex=ad, emissive=[1.05, 1.05, 1.05], base_color=[1, 1, 1, 1],
                        metallic=0.0, roughness=0.55, double_sided=True)
        elif name == "CS_CornerArrows_MAT":
            # The big chevron boards around the field wall: white arrows (LEDArrow_T) that glow in the team's colour.
            led = self.queue_texture("LEDArrow_T", tag)
            spec.update(diffuse=led, normal=None, emissive_tex=led, emissive=[1, 1, 1], base_color=[1, 1, 1, 1],
                        metallic=0.0, roughness=0.5)
        elif name == "CS_SeparatedAds_Frame_Mat":
            spec.update(diffuse=None, base_color=[0.14, 0.16, 0.2, 1], metallic=0.45, roughness=0.42)
        elif name == "CS_StadiumLights_MAT":
            spec.update(diffuse=None, base_color=[1, 0.97, 0.9, 1], emissive=[3.2, 3.0, 2.6], metallic=0.0, roughness=0.3)
        elif name == "CS_LCD_glow_MAT":
            spec.update(diffuse=None, base_color=[0.1, 0.2, 0.35, 1], emissive=[1, 1, 1], metallic=0.0, roughness=0.3)
        elif name.startswith("StadiumDay_OOB_CityBuildings") or name.startswith("CS_OOB_CityBuildings"):
            spec.update(base_color=[0.45, 0.5, 0.6, 1], roughness=0.9)
        elif name in ("grey_flat_MAT", "MAT_CS_Trim02NoGlow"):
            spec.update(diffuse=None, base_color=[0.5, 0.52, 0.58, 1], metallic=0.3, roughness=0.55)
        elif name == "StadiumGlass_Mat":
            spec.update(diffuse=None, base_color=[0.55, 0.72, 0.95, 1], metallic=0.1, roughness=0.06,
                        alpha_mode="BLEND", opacity=0.14, double_sided=True)
        elif name == "CS_ForceField_HexGage_Day_MIC":
            hextex = self.queue_texture("ForcefieldHex")
            spec.update(diffuse=None, base_color=[0.2, 0.45, 0.8, 1], metallic=0.0, roughness=0.4,
                        alpha_mode="BLEND", opacity=0.0, emissive=[0.4, 0.85, 1.6],
                        emissive_tex=hextex, double_sided=True)
            if not hextex:
                spec.update(alpha_mode="BLEND", opacity=0.12, emissive=None)
        elif name == "GoalHexGlass_MIC":
            spec.update(diffuse=None, base_color=[0.45, 0.62, 0.9, 1], metallic=0.15, roughness=0.12,
                        alpha_mode="BLEND", opacity=0.28, double_sided=True)
        elif name == "HexGlass_WithArrows_Team1_MIC":
            spec.update(diffuse=None, base_color=[0.2, 0.45, 0.95, 1], metallic=0.0, roughness=0.3,
                        alpha_mode="BLEND", opacity=0.45, emissive=[0.2, 0.55, 1.6], double_sided=True)
        elif name == "Hedge_Mat":
            spec.update(base_color=[0.08, 0.22, 0.08, 1], roughness=0.95, alpha_mode="OPAQUE")
        elif "Glow" in name or ("Light" in name and name != "CS_FieldLightTrim_01"):
            if not spec["emissive"]:
                spec["emissive"] = [0.8, 1.2, 2.0]
        if name.startswith(("Concrete", "Park_BannerScaffold", "HandRail", "CS_Stairs")):
            spec["roughness"] = max(spec["roughness"], 0.75)
            spec["metallic"] = min(spec["metallic"], 0.2)
        if name.startswith("Banner_"):
            spec.update(roughness=0.8, metallic=0.0, double_sided=True)
        return spec

    # -- meshes -----------------------------------------------------------
    def mesh(self, tag, mesh_name):
        key = (tag, mesh_name)
        if key not in self._mesh_cache:
            p = self.raw / tag / self.pkg_dirs[tag] / "StaticMesh3" / f"{mesh_name}.gltf"
            self._mesh_cache[key] = compose.read_raw_mesh(p) if p.exists() else None
        return self._mesh_cache[key]

    def crowd(self, buckets):
        """The two spectator card clouds, world-placed in CS_Day_P; one coloured quad per spectator."""
        ident = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]
        for mesh_name, team in CROWD_TEAMS:
            prims = compose.read_raw_mesh(self.raw / "cs_p/CS_Day_P/StaticMesh3" / f"{mesh_name}.gltf")
            if not prims:
                continue
            acc = dict(positions=[], normals=[], tangents=[], uv=[], indices=[], colors=[])
            compose.transform_raw(prims[0], ident, (0.0, 0.0, 0.0), acc)
            acc["positions"] = [(px * CROWD_SCALE, py * CROWD_SCALE, pz * CROWD_SCALE) for px, py, pz in acc["positions"]]
            for q in range(0, len(acc["positions"]), 4):
                px, py, pz = acc["positions"][q]
                h = math.sin(px * 12.9898 + py * 78.233 + pz * 37.719 + team * 3.1) * 43758.5453
                h -= math.floor(h)
                c = CROWD_PALETTE[int(h * len(CROWD_PALETTE)) % len(CROWD_PALETTE)]
                if h < 0.35:
                    c = CROWD_PALETTE[team]
                elif h < 0.55:
                    c = CROWD_PALETTE[2]
                shade = 0.65 + 0.5 * ((h * 17.3) % 1.0)
                # Vertex colours are linear in glTF; square the sRGB palette so the crowd reads as saturated in the output.
                col = ((c[0] * shade) ** 2.2, (c[1] * shade) ** 2.2, (c[2] * shade) ** 2.2)
                acc["colors"].extend([col] * min(4, len(acc["positions"]) - q))
            buckets[("crowd", f"Crowd_Team{team + 1}")] = acc

    def ad_placement(self):
        """The placed CS_SeparatedAds fog-sheet twin in CS_Day_P gives the ad ribbons' transform in CS_Day_OOB2."""
        p = self.raw / "cs_p" / "components.json"
        if p.exists():
            for comp in json.loads(p.read_text())["components"]:
                if comp.get("mesh") == "CS_SeparatedAds" and comp.get("placed") and comp.get("materials", [None])[0] == "BigAd_FogSheets_Mat":
                    return comp
        return dict(translation=[686.0, 0.0, 10.0], rotation=[0, 0, 0], scale=[0.995, 0.995, 0.995])

    def build(self, out_path):
        buckets = {}
        for tag, _pkg in CONFIGS:
            comps_path = self.raw / tag / "components.json"
            if not comps_path.exists():
                raise SystemExit(f"missing {comps_path}; run extract.py --arena first")
            for comp in json.loads(comps_path.read_text())["components"]:
                mesh_name = comp["mesh"]
                if mesh_name in SKIP_MESH:
                    continue
                if mesh_name == "CS_SeparatedAds" and tag != "cs_oob2":
                    continue
                if not comp.get("placed"):
                    if tag == "cs_oob2" and mesh_name == "CS_SeparatedAds":
                        twin = self.ad_placement()
                        comp = dict(comp, translation=twin["translation"], rotation=twin["rotation"], scale=twin["scale"])
                    else:
                        continue
                if comp["materials"] and all(m in SKIP_MAT or m == "Collision_Mat" for m in comp["materials"]):
                    continue
                meshes = self.mesh(tag, mesh_name)
                if not meshes:
                    continue
                m, t = compose.component_matrix(comp["translation"], comp["rotation"], comp["scale"])
                mats = comp["materials"]
                for i, prim in enumerate(meshes):
                    if i < len(mats) and mats[i]:
                        mat_name = mats[i]
                    elif prim["material"] and not prim["material"].startswith("dummy"):
                        mat_name = prim["material"]
                    elif mats:
                        mat_name = mats[0]
                    else:
                        mat_name = "Unknown"
                    if mat_name in SKIP_MAT:
                        continue
                    key = (tag, mat_name)
                    acc = buckets.get(key)
                    if acc is None:
                        acc = buckets[key] = dict(positions=[], normals=[], tangents=[], uv=[], indices=[])
                    uv_start = len(acc["uv"])
                    pos_start = len(acc["positions"])
                    compose.transform_raw(prim, m, t, acc)
                    if mat_name in GRASS_MATS:
                        for k in range(pos_start, len(acc["positions"])):
                            px, py, pz = acc["positions"][k]
                            acc["positions"][k] = (px, py * GRASS_RELIEF, pz)
                    if mesh_name == "CS_SeparatedAds" and mat_name in AD_SCREENS:
                        su, sv, ov = AD_SCREENS[mat_name]
                        for k in range(uv_start, len(acc["uv"])):
                            u, v = acc["uv"][k]
                            acc["uv"][k] = (u * su, v * sv + ov)
        self.crowd(buckets)
        resolved = []
        for (tag, name), acc in buckets.items():
            if not acc["positions"]:
                continue
            if tag == "crowd":
                spec = dict(
                    name=name, diffuse=self.tex_dir / "crowd_person.webp", normal=None, base_color=[1, 1, 1, 1],
                    metallic=0.0, roughness=0.95, alpha_mode="MASK", alpha_cutoff=0.12, double_sided=True,
                    emissive=None, emissive_tex=None,
                )
            else:
                spec = self.material_spec(tag, name)
            resolved.append((tag, name, acc, spec))
        lib = self.lib
        lib.flush_textures()
        gb = compose.GlbBuilder(lib)
        prims = []
        for tag, name, acc, spec in resolved:
            # Prefix with the source tag so same-named materials from different packages stay distinct.
            spec = dict(spec, name=f"{tag}:{name}", source_name=name)
            prims.append(dict(spec=spec, positions=acc["positions"], normals=acc["normals"], tangents=acc["tangents"],
                              uv=acc["uv"], indices=acc["indices"], colors=acc.get("colors")))
        tris = sum(len(p["indices"]) // 3 for p in prims)
        verts = sum(len(p["positions"]) for p in prims)
        print(f"arena: {len(prims)} materials, {verts} vertices, {tris} triangles")
        mi = gb.add_mesh("ChampionsField", prims)
        gb.write(out_path, [gb.add_node({"name": "ChampionsField", "mesh": mi})])
        print("wrote", out_path, Path(out_path).stat().st_size)


def build(lib, out_path):
    ArenaBuilder(lib).build(out_path)

#!/usr/bin/env python3
"""Extract Rocket League's own models and textures and build assets-src sources.

Requires:
  * an installed copy of Rocket League (Epic Games), whose TAGame/CookedPCConsole
    holds the .upk packages and .tfc texture caches;
  * UE Viewer (umodel_64.exe / umodel) — put it in tools/_umodel/win32/ (or pass
    --umodel); on WSL this runs through Windows interop.

What it does:
  1. patches a copy of the needed .upk packages so UE Viewer's Rocket League
     reader understands the current 36-byte chunk table (see patch_upk.py);
  2. exports the packages/objects with UE Viewer into a scratch folder;
  3. runs compose.py to write assets-src/{octane,fennec,ball}.glb and the extra
     textures (paint masks, boost cloud). With --arena it also exports the six
     Champions Field (Day) packages (CS_Day_*), reads their actor components
     directly (rlupk.py), bakes the helper masks and assembles
     assets-src/champions_field_day.glb.

Then `pnpm models` turns those into public/models/*.glb.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
sys.path.insert(0, str(HERE))

import arena  # noqa: E402
import rlupk  # noqa: E402
import patch_upk  # noqa: E402
import compose  # noqa: E402

PACKAGES = [
    "Core.upk", "Engine.upk", "Startup.upk",
    "Body_Octane_SF.upk", "body_grain_SF.upk",
    "GameInfo_Soccar_SF.upk",
]
ARENA_PACKAGES = [
    "CS_Day_P.upk", "CS_Day_Field.upk", "CS_Day_Grounds.upk",
    "CS_Day_Lights.upk", "CS_Day_OOB.upk", "CS_Day_OOB2.upk",
]

# tag, package, objects (empty = whole package), modes
EXPORTS = [
    ("octane", "Body_Octane_SF.upk", [], ["-gltf", "-png"]),
    ("fennec", "body_grain_SF.upk", [], ["-gltf", "-png"]),
    ("ball", "GameInfo_Soccar_SF.upk", ["Ball_DefaultBall00"], ["-gltf"]),
    ("ball", "GameInfo_Soccar_SF.upk", ["MAT_Ball_V3"], ["-png"]),
    ("wheel", "Startup.upk", ["WHEEL_Star_SM"], ["-gltf"]),
    ("wheel", "Startup.upk", ["Wheel_OEM_MIC"], ["-png"]),
]
ARENA_EXPORTS = [
    ("cs_p", "CS_Day_P.upk", [], ["-gltf", "-png"]),
    ("cs_field", "CS_Day_Field.upk", [], ["-gltf", "-png"]),
    ("cs_grounds", "CS_Day_Grounds.upk", [], ["-gltf", "-png"]),
    ("cs_lights", "CS_Day_Lights.upk", [], ["-gltf", "-png"]),
    ("cs_oob", "CS_Day_OOB.upk", [], ["-gltf", "-png"]),
    ("cs_oob2", "CS_Day_OOB2.upk", [], ["-gltf", "-png"]),
]
ARENA = [(tag, pkg.removesuffix(".upk")) for tag, pkg, _, _ in ARENA_EXPORTS]


def run(cmd, **kw):
    print("+", " ".join(str(c) for c in cmd))
    subprocess.run([str(c) for c in cmd], check=True, **kw)


def win_path(p):
    return subprocess.check_output(["wslpath", "-w", str(p)], text=True).strip()


def win_temp_root():
    if not os.path.exists("/mnt/c"):
        raise SystemExit("This extraction step expects WSL with Windows interop (or run on Windows via Git Bash).")
    local = subprocess.check_output(["cmd.exe", "/c", "echo", "%LOCALAPPDATA%"], text=True).strip().splitlines()[-1].strip()
    root_win = local + r"\rlr-extract"
    root_linux = Path(subprocess.check_output(["wslpath", "-u", root_win], text=True).strip())
    root_linux.mkdir(parents=True, exist_ok=True)
    return root_win, root_linux


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--game", default=os.environ.get("RLR_GAME", "/mnt/c/Program Files/Epic Games/rocketleague"))
    ap.add_argument("--umodel", default=str(REPO / "tools" / "_umodel" / "win32" / "umodel_64.exe"))
    ap.add_argument("--raw", default=str(REPO / "assets-src" / "raw"))
    ap.add_argument("--out", default=str(REPO / "assets-src"))
    ap.add_argument("--skip-export", action="store_true", help="reuse the raw exports already in --raw")
    ap.add_argument("--arena", action="store_true", help="also extract Champions Field (Day) and assemble the arena GLB")
    args = ap.parse_args()
    packages = list(PACKAGES)
    exports = list(EXPORTS)
    if args.arena:
        packages += ARENA_PACKAGES
        exports += ARENA_EXPORTS
    raw_repo = Path(args.raw)
    out = Path(args.out)
    raw_repo.mkdir(parents=True, exist_ok=True)
    game = Path(args.game) / "TAGame" / "CookedPCConsole"

    if not args.skip_export:
        umodel = Path(args.umodel)
        if not umodel.exists():
            raise SystemExit(f"UE Viewer not found at {umodel}. Put umodel_64.exe there or pass --umodel.")
        os.chmod(umodel, 0o755)
        if not game.exists():
            raise SystemExit(f"Rocket League cooked content not found under {game}")

        root_win, root_linux = win_temp_root()
        mirror_linux = root_linux / "game" / "TAGame" / "CookedPCConsole"
        mirror_linux.mkdir(parents=True, exist_ok=True)
        raw_win_linux = root_linux / "raw"
        raw_win_linux.mkdir(parents=True, exist_ok=True)
        mirror_win = win_path(mirror_linux)
        raw_win = win_path(raw_win_linux)

        print("Patching packages into", mirror_linux)
        for pkg in packages:
            src = game / pkg
            if not src.exists():
                print("  missing:", pkg)
                continue
            patch_upk.patch(str(src), str(mirror_linux / pkg))

        print("Linking texture caches")
        for tfc in game.glob("*.tfc"):
            dst = mirror_linux / tfc.name
            if dst.exists():
                continue
            try:
                os.link(tfc, dst)
            except OSError:
                subprocess.run(["cmd.exe", "/c", "mklink", "/H", win_path(dst), win_path(tfc)], check=False)

        for tag, pkg, objs, modes in exports:
            out_dir = raw_win_linux / tag
            out_dir.mkdir(parents=True, exist_ok=True)
            cmd = [
                umodel, "-game=rocketleague", f"-path={mirror_win}", "-export", *modes,
                f"-out={win_path(out_dir)}", pkg, *objs,
            ]
            run(cmd, cwd=str(umodel.parent))

        print("Copying raw exports into", raw_repo)
        for tag in {t for t, *_ in exports}:
            src = raw_win_linux / tag
            if src.exists():
                shutil.copytree(src, raw_repo / tag, dirs_exist_ok=True)

    if args.arena:
        print("Reading Champions Field (Day) placements")
        for tag, pkg in ARENA:
            u = rlupk.RLUpk(str(game / f"{pkg}.upk"))
            comps = rlupk.extract_scene(u)
            secs = {}
            for c in comps:
                m = c["mesh"]
                if m not in secs:
                    e = u.find_export(m, "StaticMesh")
                    secs[m] = len(rlupk.mesh_sections(u, e)) if e else 0
            for c in comps:
                c["sections"] = secs.get(c["mesh"], 0)
            (raw_repo / tag / "components.json").write_text(json.dumps({"package": pkg, "components": comps}))

    print("Composing source models")
    lib = compose.Library(raw_repo)
    lib.tex_dir = out / "tex"
    compose.build_car(lib, "octane", out / "octane.glb")
    compose.build_car(lib, "fennec", out / "fennec.glb")
    compose.build_ball(lib, out / "ball.glb")
    compose.extras(lib, out / "textures")
    if args.arena:
        run(["node", str(HERE / "arena_bake.mjs"), str(raw_repo), str(lib.tex_dir), str(out / "textures")], cwd=str(REPO))
        arena.build(lib, out / "champions_field_day.glb")
        compose.build_pads(lib, out / "boost_pad.glb")
    lib.flush_textures()
    print("Done. Now run `pnpm models` to build public/models.")


if __name__ == "__main__":
    main()

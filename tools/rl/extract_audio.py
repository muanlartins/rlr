#!/usr/bin/env python3
"""Extract the replay sounds from Rocket League's own Wwise banks.

Needs `vgmstream-cli` (decodes Wwise banks) and `ffmpeg` (Vorbis). The Wwise
event ids are FNV-1 (lower-case) hashes of the event names in the .upk sound
cues, which is how the streams below were matched to their events:

  boost_loop      SFX_Boost_Standard.bnk        #3   Play_Boost_Standard_Loop (steady layer)
  boost_start     SFX_Boost_Standard.bnk        #1   boost jet attack burst
  ball_fly        SFX_Ball.bnk                  #2   Play_Ball_Flying_Loop
  ball_roll       SFX_Ball.bnk                  #3   Play_Ball_Rolling_Loop
  ball_hit        SFX_Impacts.bnk               #15  Play_Impact_Ball (short impact)
  ball_hit_hard   SFX_Impacts.bnk               #17  another short impact
  goal_explosion  SFX_GoalExplosion_NewDefault.bnk #1 default goal explosion
  goal_event      SFX_GoalEvent.bnk             #8   Play_GoalEvent_Explosion (one layer)
  goal_horn       SFX_AMB_CelebrationStadium.bnk #24 Play_GoalEvent_Horn_CelebrationStadium
  crowd           SFX_BG_Crowd.bnk              #33  crowd bed loop for Play_BG_Crowd_01

Usage: python3 tools/rl/extract_audio.py [--game DIR] [--out public/audio]
"""
import argparse
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent

# name: (bank, substream, mono)
SOUNDS = {
    "boost_loop": ("SFX_Boost_Standard.bnk", 3),
    "boost_start": ("SFX_Boost_Standard.bnk", 1),
    "ball_fly": ("SFX_Ball.bnk", 2),
    "ball_roll": ("SFX_Ball.bnk", 3),
    "ball_hit": ("SFX_Impacts.bnk", 15),
    "ball_hit_hard": ("SFX_Impacts.bnk", 17),
    "goal_explosion": ("SFX_GoalExplosion_NewDefault.bnk", 1),
    "goal_event": ("SFX_GoalEvent.bnk", 8),
    "goal_horn": ("SFX_AMB_CelebrationStadium.bnk", 24),
    "crowd": ("SFX_BG_Crowd.bnk", 33),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--game", default=os.environ.get("RLR_GAME", "/mnt/c/Program Files/Epic Games/rocketleague"))
    ap.add_argument("--out", default=str(REPO / "public" / "audio"))
    ap.add_argument("--vgmstream", default=shutil.which("vgmstream-cli") or "vgmstream-cli")
    args = ap.parse_args()
    bank_dir = Path(args.game) / "TAGame" / "CookedPCConsole"
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("ffmpeg not found")
    with tempfile.TemporaryDirectory() as tmp:
        for name, (bank, stream) in SOUNDS.items():
            src = bank_dir / bank
            if not src.exists():
                print("missing bank", src)
                continue
            wav = Path(tmp) / f"{name}.wav"
            subprocess.run([args.vgmstream, "-i", "-s", str(stream), "-o", str(wav), str(src)],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            dst = out / f"{name}.ogg"
            subprocess.run([ffmpeg, "-v", "error", "-y", "-i", str(wav), "-vn", "-ac", "2", "-ar", "48000",
                            "-c:a", "libvorbis", "-q:a", "5", str(dst)], check=True)
            print(f"{name}.ogg  <- {bank} #{stream}  ({dst.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()

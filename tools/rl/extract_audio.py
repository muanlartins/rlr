#!/usr/bin/env python3
"""Extract the replay sounds from Rocket League's own Wwise banks.

Needs `vgmstream-cli` (decodes Wwise banks) and `ffmpeg` (Vorbis). The Wwise
event ids are FNV-1 (lower-case) hashes of the event names in the .upk sound
cues, which is how the streams below were matched to their events:

  boost_loop      SFX_Boost_Standard.bnk        #3   Play_Boost_Standard_Loop (steady layer)
  boost_start     SFX_Boost_Standard.bnk        #1   boost jet attack burst
  boost_pickup    SFX_UI_Boost.bnk              #8   Play_Boost_Pickup_Pad_Local
  ball_fly        SFX_Ball.bnk                  #2   Play_Ball_Flying_Loop
  ball_roll       SFX_Ball.bnk                  #3   Play_Ball_Rolling_Loop
  ball_hit        SFX_Impacts.bnk               #15  Play_Impact_Ball (short impact)
  ball_hit_hard   SFX_Impacts.bnk               #17  another short impact
  jump            SFX_Car_Movements.bnk         #1   Play_Car_Movement_Jump
  double_jump     SFX_Car_Movements.bnk         #13  Play_Car_Movement_DoubleJump
  dodge           SFX_Car_Movements.bnk         #12  Play_Car_Movement_Dodge
  supersonic      SFX_VehicleElements.bnk       #1   Play_Vehicle_SuperSonic
  supersonic_loop SFX_UI_Boost.bnk              #6   Play_Vehicle_SuperSonic_Loop (loop 0.242-4.428 s)
  engine_octane   SFX_Motor_Pepe.bnk            #2   Play_Engine_pepe loop (0.145-2.035 s); the Octane is "Pepe"
  engine_fennec   SFX_Motor_Feline.bnk          #2   Play_Car_Feline engine loop (Grain's own bank is a Wwise plugin)
  demo            SFX_Impacts.bnk               #124 Play_Impact_Car_Explode
  goal_explosion  SFX_GoalExplosion_NewDefault.bnk #1 default goal explosion
  goal_event      SFX_GoalEvent.bnk             #8   Play_GoalEvent_Explosion (one layer)
  goal_horn       SFX_AMB_CelebrationStadium.bnk #24 Play_GoalEvent_Horn_CelebrationStadium
  crowd           SFX_BG_Crowd.bnk              #33  crowd bed loop for Play_BG_Crowd_01
  crowd_cheer     SFX_BG_Crowd.bnk              #4   Play_BG_Crowd_OneShots_GoalApplause_US
  count_01..10    SFX_BG_Crowd.bnk              #18/154/60/170/10/21/120/55/126/19  Play_BG_Crowd_Countdown_01..10

Usage: python3 tools/rl/extract_audio.py [--game DIR] [--out public/audio]
"""
import argparse
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent

# name: (bank, substream[, (trim start s, trim length s)])
SOUNDS = {
    "boost_loop": ("SFX_Boost_Standard.bnk", 3),
    "boost_start": ("SFX_Boost_Standard.bnk", 1),
    "boost_pickup": ("SFX_UI_Boost.bnk", 8),
    "ball_fly": ("SFX_Ball.bnk", 2),
    "ball_roll": ("SFX_Ball.bnk", 3),
    "ball_hit": ("SFX_Impacts.bnk", 15),
    "ball_hit_hard": ("SFX_Impacts.bnk", 17),
    "jump": ("SFX_Car_Movements.bnk", 1),
    "double_jump": ("SFX_Car_Movements.bnk", 13),
    "dodge": ("SFX_Car_Movements.bnk", 12),
    "supersonic": ("SFX_VehicleElements.bnk", 1),
    "supersonic_loop": ("SFX_UI_Boost.bnk", 6, (0.242, 4.186)),
    "engine_octane": ("SFX_Motor_Pepe.bnk", 2, (0.145, 1.890)),
    "engine_fennec": ("SFX_Motor_Feline.bnk", 2),
    "demo": ("SFX_Impacts.bnk", 124),
    "goal_explosion": ("SFX_GoalExplosion_NewDefault.bnk", 1),
    "goal_event": ("SFX_GoalEvent.bnk", 8),
    "goal_horn": ("SFX_AMB_CelebrationStadium.bnk", 24),
    "crowd": ("SFX_BG_Crowd.bnk", 33),
    "crowd_cheer": ("SFX_BG_Crowd.bnk", 4),
    "count_01": ("SFX_BG_Crowd.bnk", 18),
    "count_02": ("SFX_BG_Crowd.bnk", 154),
    "count_03": ("SFX_BG_Crowd.bnk", 60),
    "count_04": ("SFX_BG_Crowd.bnk", 170),
    "count_05": ("SFX_BG_Crowd.bnk", 10),
    "count_06": ("SFX_BG_Crowd.bnk", 21),
    "count_07": ("SFX_BG_Crowd.bnk", 120),
    "count_08": ("SFX_BG_Crowd.bnk", 55),
    "count_09": ("SFX_BG_Crowd.bnk", 126),
    "count_10": ("SFX_BG_Crowd.bnk", 19),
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
        for name, entry in SOUNDS.items():
            bank, stream = entry[0], entry[1]
            trim = entry[2] if len(entry) > 2 else None
            src = bank_dir / bank
            if not src.exists():
                print("missing bank", src)
                continue
            wav = Path(tmp) / f"{name}.wav"
            subprocess.run([args.vgmstream, "-i", "-s", str(stream), "-o", str(wav), str(src)],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            dst = out / f"{name}.ogg"
            cut = ["-ss", str(trim[0]), "-t", str(trim[1])] if trim else []
            subprocess.run([ffmpeg, "-v", "error", "-y", *cut, "-i", str(wav), "-vn", "-ac", "2", "-ar", "48000",
                            "-c:a", "libvorbis", "-q:a", "5", str(dst)], check=True)
            print(f"{name}.ogg  <- {bank} #{stream}  ({dst.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()

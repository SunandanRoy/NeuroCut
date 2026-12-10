import os
import subprocess
import sys

import pytest

os.environ["MOCK_INFERENCE"] = "true"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@pytest.fixture(scope="session")
def sample_video(tmp_path_factory) -> str:
    """6 s synthetic clip with a hard cut at 3 s and a tone."""
    d = tmp_path_factory.mktemp("media")
    out = str(d / "clip.mp4")
    subprocess.run([
        "ffmpeg", "-y", "-v", "error",
        "-f", "lavfi", "-i", "testsrc=size=320x240:rate=15:duration=3",
        "-f", "lavfi", "-i", "color=c=red:size=320x240:rate=15:duration=3",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=6",
        "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]",
        "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", out,
    ], check=True, capture_output=True)
    return out

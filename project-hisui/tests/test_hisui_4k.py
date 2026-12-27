import struct
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "settings"))
import hisui_4k as t

INI = "# mine\r\nresolution = 1.5x\r\nvolume = 1.00\r\nfullscreen = 0\r\n"
SCALE = "[scale] frame 9 drawable 3840x2160 -> render scale 2.000x2.000 (reshape 0)\n"


class Tool(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data = Path(tmp.name)
        (self.data / "ceus.ini").write_bytes(INI.encode())

    def ini(self):
        return (self.data / "ceus.ini").read_bytes().decode()

    def test_apply_sets_preset_and_keeps_other_lines(self):
        t.apply(self.data)
        for line in ("# mine", "volume = 1.00", "resolution = 2x", "fullscreen = 1", "aniso16 = 1"):
            self.assertIn(line + "\r\n", self.ini())
        self.assertNotIn("1.5x", self.ini())

    def test_restore_returns_original_and_keeps_later_changes(self):
        t.apply(self.data)
        (self.data / "ceus.ini").write_bytes(self.ini().replace("volume = 1.00", "volume = 2.00").encode())
        t.restore(self.data)
        self.assertEqual(self.ini(), INI.replace("volume = 1.00", "volume = 2.00"))

    def test_second_apply_refused_so_the_old_values_survive(self):
        t.apply(self.data)
        with self.assertRaises(SystemExit):
            t.apply(self.data)
        t.restore(self.data)
        self.assertEqual(self.ini(), INI)

    def test_missing_ini(self):
        (self.data / "ceus.ini").unlink()
        with self.assertRaises(SystemExit):
            t.apply(self.data)

    def evidence(self, size):
        (self.data / "logs").mkdir()
        (self.data / "logs" / "Ceus.log").write_text(SCALE)
        (self.data / "build").mkdir()
        png = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", *size)
        (self.data / "build" / "pass_000.png").write_bytes(png)

    def test_check_confirms_4k(self):
        self.evidence((3840, 2160))
        self.assertTrue(t.check(self.data)[1])

    def test_check_rejects_small_frame_even_with_2x_scale(self):
        self.evidence((2560, 1440))
        self.assertFalse(t.check(self.data)[1])

    def test_check_without_evidence(self):
        self.assertFalse(t.check(self.data)[1])


if __name__ == "__main__":
    unittest.main()

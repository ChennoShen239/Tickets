import hashlib
from pathlib import Path
import unittest


class AssetVersionsTest(unittest.TestCase):
    def test_wallet_page_uses_current_scripts_and_styles(self):
        root = Path(__file__).resolve().parents[1]
        page = (root / "index.html").read_text(encoding="utf-8")
        for attribute, filename in [
            ("href", "tickets.css"),
            ("src", "wallet-history.js"),
            ("src", "tickets.js"),
        ]:
            with self.subTest(filename=filename):
                version = hashlib.sha256((root / filename).read_bytes()).hexdigest()[:12]
                expected = f'{attribute}="{filename}?v={version}"'
                self.assertTrue(expected in page, f"Update index.html to use {expected}")


if __name__ == "__main__":
    unittest.main()

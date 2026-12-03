"""A photo of a paper invoice for the supplier price import (web/js/invoicephoto.js, in Node).

The photo itself is read in the browser (Tesseract.js); these tests cover what happens to the text it gives:
misread prices mended, then the same product lines and prices as the PDF of the same invoice.
"""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIX = ROOT / "tests" / "fixtures" / "suppliers"

SCRIPT = r"""
import { readFileSync } from 'node:fs';
import { cleanInvoiceText, fixNumber, isPhoto, photoRows } from './web/js/invoicephoto.js';
import { invoiceRows } from './web/js/invoice.js';
import { readSupplierFile, defaultPicks, toPrices } from './web/js/supplier.js';
const [photoPath, pdfPath] = JSON.parse(readFileSync(0, 'utf8'));
const prices = (rows) => { const r = readSupplierFile(rows); return { date: r.date, rows: r.rows.map((x) => [x.item, x.description, x.price && x.price.p, x.price && x.price.per, x.food]),
  prices: toPrices(r.rows, defaultPicks(r.rows, { date: r.date }), 'Sysco', r.date) }; };
const photo = photoRows(readFileSync(photoPath, 'utf8'));
const b = (a) => Uint8Array.from(a);
console.log(JSON.stringify({
  fix: Object.fromEntries(['S12.50', '$12.50', '12,50', '1O.5O', 'l2.99', '$1,234.56', '1.234,56', '1,000', 'OIL', 'SOLID', 'S5.00', 'BOLD', '6/5', '41.20', '12.5'].map((t) => [t, fixNumber(t)])),
  clean: cleanInvoiceText('| 1  CS  MILK WHOLE 2299001 | S3O. 40 | $ 30.40 |\n——————\n~ ~ .\nOIL CANOLA 12 .50'),
  photo: prices(photo), pdf: prices(invoiceRows(readFileSync(pdfPath, 'utf8'))),
  flags: [photo.invoice, photo.photo, photo.supplier],
  isPhoto: {
    jpeg: isPhoto(b([0xff, 0xd8, 0xff, 0xe0])), png: isPhoto(b([0x89, 0x50, 0x4e, 0x47])),
    heic: isPhoto(b([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])),
    webp: isPhoto(b([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])),
    pdf: isPhoto(b([0x25, 0x50, 0x44, 0x46])), csv: isPhoto(new TextEncoder().encode('Item,Description')),
    byType: isPhoto(b([1, 2, 3]), 'image/heic'),
  },
}));
"""


@unittest.skipUnless(shutil.which("node"), "needs Node")
class InvoicePhoto(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        inp = json.dumps([str(FIX / "sysco_invoice_photo_ocr.txt"), str(FIX / "sysco_invoice_text.txt")])
        res = subprocess.run(["node", "--input-type=module", "-e", SCRIPT], cwd=ROOT, input=inp, capture_output=True, text=True, timeout=60)
        if res.returncode:
            raise AssertionError(res.stderr)
        cls.o = json.loads(res.stdout)

    def test_misread_prices_are_mended(self):
        f = self.o["fix"]
        self.assertEqual(f["S12.50"], "12.50")
        self.assertEqual(f["$12.50"], "12.50")
        self.assertEqual(f["12,50"], "12.50")
        self.assertEqual(f["1O.5O"], "10.50")
        self.assertEqual(f["l2.99"], "12.99")
        self.assertEqual(f["$1,234.56"], "1234.56")
        self.assertEqual(f["1.234,56"], "1234.56")
        self.assertEqual(f["S5.00"], "5.00")

    def test_words_and_other_numbers_are_left_alone(self):
        f = self.o["fix"]
        for t in ("OIL", "SOLID", "BOLD", "6/5", "1,000", "12.5"):
            self.assertEqual(f[t], t, t)
        self.assertEqual(f["41.20"], "41.20")

    def test_clean_text(self):
        lines = self.o["clean"].split("\n")
        self.assertNotIn("|", self.o["clean"])
        self.assertIn("30.40", lines[0])
        self.assertNotIn("S30", lines[0])
        self.assertEqual(lines[-1].split()[-1], "12.50")
        self.assertFalse(any(re.fullmatch(r"[\W_]+", l) for l in lines if l), "lines of only symbols dropped")

    def test_photo_reads_like_the_pdf_of_the_same_invoice(self):
        photo, pdf = self.o["photo"], self.o["pdf"]
        self.assertEqual(len(photo["rows"]), 5)
        self.assertEqual(photo["rows"], pdf["rows"])
        self.assertEqual(photo["prices"], pdf["prices"])
        self.assertEqual(photo["date"], "2026-11-12")

    def test_prices_from_the_photo(self):
        p = self.o["photo"]["prices"]
        self.assertAlmostEqual(p["milk"]["p"], 7.6)          # 4/1 GAL at $30.40
        self.assertEqual(p["milk"]["per"], "gallon")
        self.assertAlmostEqual(p["egg"]["p"], round(41.25 / 180, 4))
        self.assertEqual(p["milk"]["src"], "Sysco #2299001")

    def test_marked_as_a_photo_invoice(self):
        self.assertEqual(self.o["flags"], [True, True, "Sysco"])

    def test_photo_detection(self):
        d = self.o["isPhoto"]
        self.assertTrue(d["jpeg"] and d["png"] and d["heic"] and d["webp"] and d["byType"])
        self.assertFalse(d["pdf"] or d["csv"])

    def test_same_photo_reader_as_recipe_scans(self):
        """One copy of Tesseract.js in the browser cache, not two versions."""
        url = re.compile(r"TESSERACT = '([^']+)'")
        a = url.search((ROOT / "web/js/invoicephoto.js").read_text()).group(1)
        b = url.search((ROOT / "web/js/getin.js").read_text()).group(1)
        self.assertEqual(a, b)

    def test_offline_copy_includes_the_module(self):
        self.assertIn("'js/invoicephoto.js'", (ROOT / "web/sw.js").read_text())


if __name__ == "__main__":
    unittest.main()

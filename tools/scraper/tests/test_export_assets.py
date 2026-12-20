import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from export_assets import HEADER, finish, table
from tests.pictures import png


class ExportAssets(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.folder = root / 'export'
        self.db = root / 'db'
        self.stock = root / 'compobj.txt'
        self.world = root / 'data/world.db'
        self.stock.write_text('1,3,C13,TrophyName_Abbr15_13,0\n')
        self.db.mkdir()
        (self.db / 'LanguageStrings1.txt').write_text(
            HEADER + '\nLeagueName_950\tOld name\t-42\nTrophyName_13\tPremier League\t12\n')
        (self.db / 'LanguageStrings2.txt').write_text(HEADER + '\n')
        (self.folder / 'compdata').mkdir(parents=True)
        (self.folder / 'compdata/compobj.txt').write_text(self.stock.read_text() +
            '2,3,C950,TrophyName_Abbr15_950,0\n3,3,C1336,TrophyName_Abbr15_1336,0\n')
        self.names = {'TrophyName_Abbr15_950': 'Gold Cup', 'TrophyName_Abbr15_1336': 'Egyptian Premier League',
                      'TeamName_20000': 'Test team'}
        self.picture = png(12, 12, lambda x, y: (0, 255, 100, 255))

    def export(self):
        return finish(self.folder, self.db, self.names, self.world, self.stock, offline=True)

    def test_public_logos_and_full_tables(self):
        with patch('export_assets.logo', return_value=(self.picture, 'source')) as fetch:
            self.export()
        self.assertEqual(fetch.call_count, 2)
        self.assertTrue(fetch.call_args.args[1].endswith('/Egyptian_Premier_League'))
        self.assertEqual((self.folder / 'league-logos/l1336.png').read_bytes(), self.picture)
        self.assertFalse((self.folder / 'league-logos/l13.png').exists())
        self.assertEqual(table(self.folder / 'LanguageStrings1.txt'),
                         [['LeagueName_950', 'Gold Cup', '-42'], ['TrophyName_13', 'Premier League', '12']])
        self.assertEqual(table(self.db / 'LanguageStrings1.txt')[0][1], 'Old name')
        rows = table(self.folder / 'LanguageStrings2.txt')
        self.assertIn(['TrophyName_1336', 'Egyptian Premier League', '0'], rows)
        self.assertIn(['TeamName_20000', 'Test team', '0'], rows)
        self.assertEqual(len({r[0] for r in rows}), len(rows))
        self.assertNotIn('LeagueName_950', {r[0] for r in rows})
        self.assertRaises(FileExistsError, self.export)

    def test_local_and_missing(self):
        logos = self.world.parent / 'league-logos'
        logos.mkdir(parents=True)
        (logos / 'l950.png').write_bytes(self.picture)
        self.assertIn('1 of 2', self.export())
        status = json.loads((self.folder / 'competition-assets.json').read_text())['logos']
        self.assertEqual(status['950']['source'], 'local')
        self.assertIn('missing', status['1336'])
        self.assertTrue((self.folder / 'LanguageStrings2.txt').is_file())

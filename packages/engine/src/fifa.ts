/**
 * FIFA's three-letter country codes, as squad lists write a player's country ("EGY").
 *
 * The game has three-letter abbreviations of its own (`nationname_abbr3_<id>`), and they are
 * NOT these codes: the game writes GHN for Ghana, IVC for Côte d'Ivoire, and SLV for
 * Slovenia, which is El Salvador's FIFA code. So a FIFA code is never looked up in the
 * game's strings. It is turned into an ISO country code here, and nations.txt has that
 * (`isocountrycode`).
 */
import type { FcNation } from './worlddb/fc.ts';

/**
 * FIFA code -> ISO 3166 code as `data/world.db` writes a country: two letters, and
 * `GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR` for the four British associations.
 */
export const FIFA_TO_ISO: Readonly<Record<string, string>> = {
  AFG: 'AF', AIA: 'AI', ALB: 'AL', ALG: 'DZ', AND: 'AD', ANG: 'AO', ARG: 'AR', ARM: 'AM', ARU: 'AW', ASA: 'AS', ATG: 'AG', AUS: 'AU', AUT: 'AT', AZE: 'AZ',
  BAH: 'BS', BAN: 'BD', BDI: 'BI', BEL: 'BE', BEN: 'BJ', BER: 'BM', BFA: 'BF', BHR: 'BH', BHU: 'BT', BIH: 'BA', BLR: 'BY', BLZ: 'BZ', BOL: 'BO', BOT: 'BW',
  BRA: 'BR', BRB: 'BB', BRU: 'BN', BUL: 'BG', CAM: 'KH', CAN: 'CA', CAY: 'KY', CGO: 'CG', CHA: 'TD', CHI: 'CL', CHN: 'CN', CIV: 'CI', CMR: 'CM', COD: 'CD',
  COK: 'CK', COL: 'CO', COM: 'KM', CPV: 'CV', CRC: 'CR', CRO: 'HR', CTA: 'CF', CUB: 'CU', CUW: 'CW', CYP: 'CY', CZE: 'CZ', DEN: 'DK', DJI: 'DJ', DMA: 'DM',
  DOM: 'DO', ECU: 'EC', EGY: 'EG', ENG: 'GB-ENG', EQG: 'GQ', ERI: 'ER', ESP: 'ES', EST: 'EE', ETH: 'ET', FIJ: 'FJ', FIN: 'FI', FRA: 'FR', FRO: 'FO', GAB: 'GA',
  GAM: 'GM', GEO: 'GE', GER: 'DE', GHA: 'GH', GIB: 'GI', GNB: 'GW', GRE: 'GR', GRN: 'GD', GUA: 'GT', GUI: 'GN', GUM: 'GU', GUY: 'GY', HAI: 'HT', HKG: 'HK',
  HON: 'HN', HUN: 'HU', IDN: 'ID', IND: 'IN', IRL: 'IE', IRN: 'IR', IRQ: 'IQ', ISL: 'IS', ISR: 'IL', ITA: 'IT', JAM: 'JM', JOR: 'JO', JPN: 'JP', KAZ: 'KZ',
  KEN: 'KE', KGZ: 'KG', KOR: 'KR', KOS: 'XK', KSA: 'SA', KUW: 'KW', LAO: 'LA', LBN: 'LB', LBR: 'LR', LBY: 'LY', LCA: 'LC', LES: 'LS', LIE: 'LI', LTU: 'LT',
  LUX: 'LU', LVA: 'LV', MAC: 'MO', MAD: 'MG', MAR: 'MA', MAS: 'MY', MDA: 'MD', MDV: 'MV', MEX: 'MX', MKD: 'MK', MLI: 'ML', MLT: 'MT', MNE: 'ME', MNG: 'MN',
  MOZ: 'MZ', MRI: 'MU', MSR: 'MS', MTN: 'MR', MWI: 'MW', MYA: 'MM', NAM: 'NA', NCA: 'NI', NCL: 'NC', NED: 'NL', NEP: 'NP', NGA: 'NG', NIG: 'NE', NIR: 'GB-NIR',
  NOR: 'NO', NZL: 'NZ', OMA: 'OM', PAK: 'PK', PAN: 'PA', PAR: 'PY', PER: 'PE', PHI: 'PH', PLE: 'PS', PNG: 'PG', POL: 'PL', POR: 'PT', PRK: 'KP', PUR: 'PR',
  QAT: 'QA', ROU: 'RO', RSA: 'ZA', RUS: 'RU', RWA: 'RW', SAM: 'WS', SCO: 'GB-SCT', SDN: 'SD', SEN: 'SN', SEY: 'SC', SIN: 'SG', SKN: 'KN', SLE: 'SL', SLV: 'SV',
  SMR: 'SM', SOL: 'SB', SOM: 'SO', SRB: 'RS', SRI: 'LK', SSD: 'SS', STP: 'ST', SUI: 'CH', SUR: 'SR', SVK: 'SK', SVN: 'SI', SWE: 'SE', SWZ: 'SZ', SYR: 'SY',
  TAH: 'PF', TAN: 'TZ', TCA: 'TC', TGA: 'TO', THA: 'TH', TJK: 'TJ', TKM: 'TM', TLS: 'TL', TOG: 'TG', TPE: 'TW', TRI: 'TT', TUN: 'TN', TUR: 'TR', UAE: 'AE',
  UGA: 'UG', UKR: 'UA', URU: 'UY', USA: 'US', UZB: 'UZ', VAN: 'VU', VEN: 'VE', VGB: 'VG', VIE: 'VN', VIN: 'VC', VIR: 'VI', WAL: 'GB-WLS', YEM: 'YE', ZAM: 'ZM',
  ZIM: 'ZW',
};

/** The names nations.txt has for the four associations that share the ISO code `GB`. */
const BRITISH: Readonly<Record<string, string>> = { 'GB-ENG': 'England', 'GB-SCT': 'Scotland', 'GB-WLS': 'Wales', 'GB-NIR': 'Northern Ireland' };

/** The country a FIFA code stands for, as `data/world.db` writes a country (`EG`, `GB-ENG`), or null for a code FIFA does not have. */
export function fifaCountry(code: string): string | null {
  return FIFA_TO_ISO[code.trim().toUpperCase()] ?? null;
}

/**
 * `nationid` of the nation of the game that a FIFA code stands for, or null when the code is
 * not one of FIFA's or the game does not have exactly one nation for it.
 */
export function nationOfFifaCode(code: string, nations: readonly FcNation[]): number | null {
  const country = fifaCountry(code);
  if (country === null) return null;
  const british = BRITISH[country];
  const found = british !== undefined
    ? nations.filter((n) => n.iso2 === 'GB' && n.name.trim().toLowerCase() === british.toLowerCase())
    : nations.filter((n) => n.iso2 === country);
  return found.length === 1 ? found[0]!.nationId : null;
}

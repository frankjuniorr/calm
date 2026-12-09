const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

const ISO: Record<string, string> = {
  brasil: 'BR', eua: 'US', 'estados unidos': 'US', inglaterra: 'GB', 'reino unido': 'GB', alemanha: 'DE', franca: 'FR', italia: 'IT', espanha: 'ES',
  portugal: 'PT', argentina: 'AR', colombia: 'CO', peru: 'PE', jamaica: 'JM', canada: 'CA', belgica: 'BE', russia: 'RU', suica: 'CH', suecia: 'SE',
  australia: 'AU', cuba: 'CU', holanda: 'NL', 'paises baixos': 'NL', japao: 'JP', mexico: 'MX', chile: 'CL', uruguai: 'UY', paraguai: 'PY',
  bolivia: 'BO', venezuela: 'VE', equador: 'EC', irlanda: 'IE', noruega: 'NO', dinamarca: 'DK', finlandia: 'FI', polonia: 'PL', grecia: 'GR',
  turquia: 'TR', china: 'CN', india: 'IN', coreia: 'KR', 'coreia do sul': 'KR', africa: 'ZA', 'africa do sul': 'ZA', nigeria: 'NG', angola: 'AO',
  'cabo verde': 'CV', mocambique: 'MZ', israel: 'IL', austria: 'AT', hungria: 'HU', 'republica tcheca': 'CZ', tchequia: 'CZ', ucrania: 'UA',
  'nova zelandia': 'NZ', senegal: 'SN', mali: 'ML', gana: 'GH', egito: 'EG', marrocos: 'MA', argelia: 'DZ', indonesia: 'ID', tailandia: 'TH',
}
const SPECIAL: Record<string, string> = {
  europa: '🇪🇺', escocia: '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}', gales: '🏴\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}',
  desconhecido: '🌐', mundo: '🌐',
}

/** Flag emoji for a country name in Portuguese ('' when unknown). */
export function flag(country: string): string {
  const k = norm(country)
  if (SPECIAL[k]) return SPECIAL[k]
  const iso = ISO[k]
  return iso ? String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : ''
}

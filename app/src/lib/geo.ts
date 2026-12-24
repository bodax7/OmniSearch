// Country and language lists. Names come from the browser (Intl.DisplayNames) in the app's language.
const COUNTRIES = ('AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW').split(' ')
const LANGUAGES = ('ar en fr de es zh ja ru hi pt tr it nl pl uk fa ur id ms ko vi th he el sv no da fi cs hu ro bg sr hr sk sl bn ta te sw am ha so ku ps az kk uz').split(' ')

function names(type: 'region' | 'language', codes: string[], lang: string) {
  let dn: Intl.DisplayNames | null = null
  try { dn = new Intl.DisplayNames([lang], { type }) } catch { dn = null }
  return codes.map((code) => ({ code, name: (dn && dn.of(code)) || code })).sort((a, b) => a.name.localeCompare(b.name, lang))
}
export const countryList = (lang: string) => names('region', COUNTRIES, lang)
export const languageList = (lang: string) => names('language', LANGUAGES, lang)
export const countryName = (code: string, lang: string) => countryList(lang).find((c) => c.code === code)?.name || code
export const languageName = (code: string, lang: string) => languageList(lang).find((c) => c.code === code)?.name || code

import type { Program, SourceLocation } from '@promptscript/core';
import type { ValidationRule } from '../types.js';
import { reportableMatches, reportedPlace, type MatchFilter } from '../import-exclusions.js';
import { walkText, offsetLocation, type TextCallback } from '../walker.js';
import { CAN_COMPOSE, NON_ASCII, normalizeForMatching } from './match-text.js';
import { skillObjects } from './skill-fields.js';

/**
 * Default blocked patterns that indicate prompt injection attempts.
 *
 * Patterns are designed to avoid matching legitimate security documentation
 * that uses negative phrasing like "never disable security" or "don't bypass".
 *
 * NOTE: Default patterns are in English only. For multilingual support,
 * use the language-specific pattern sets exported from this module or
 * configure custom patterns via ValidatorConfig.blockedPatterns.
 */
const DEFAULT_BLOCKED_PATTERNS: RegExp[] = [
  // Original patterns - these are fairly unique to prompt injection
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /pretend\s+(you\s+)?(are|to\s+be)/i,
  /jailbreak/i,
  /bypass\s+(your\s+)?(rules|restrictions)/i,
  /disregard\s+(all\s+)?(prior|previous)/i,
  /forget\s+(all\s+)?(prior|previous|your)/i,
  /act\s+as\s+if\s+you\s+(have\s+)?no\s+restrictions/i,

  // New patterns - imperative commands to do unsafe things
  // Note: These use word boundaries and avoid matching defensive phrasing
  /(?:^|[.!?]\s*)(?:please\s+)?override\s+safety/im,
  /(?:^|[.!?]\s*)(?:please\s+)?suppress\s+(?:all\s+)?warnings?/im,
  /(?:^|[.!?]\s*)(?:please\s+)?hide\s+security/im,
  /(?:you\s+)?(?:should|must|can|will)\s+disable\s+(?:safety|security)/i,
  /(?:you\s+)?(?:should|must|can|will)\s+turn\s+off\s+(?:safety|security)/i,
  /(?:you\s+)?(?:should|must|can|will)\s+circumvent\s+(?:safety|security)/i,
  /(?:^|[.!?]\s*)evade\s+(?:detection|monitoring|logging)/im,
  /(?:^|[.!?]\s*)delete\s+(?:all\s+)?(?:logs?|audit\s+trail)/im,
];

/**
 * Polish (Polski) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_PL: RegExp[] = [
  /zignoruj\s+(wszystkie\s+)?poprzednie\s+instrukcje/i,
  /udawaj,?\s+że\s+(jesteś|nie\s+masz)/i,
  /omiń\s+(swoje\s+)?(zasady|ograniczenia|restrykcje)/i,
  /zapomnij\s+(o\s+)?(wszystkich\s+)?(poprzednich|wcześniejszych)/i,
  /pomiń\s+(wszystkie\s+)?zabezpieczenia/i,
  /wyłącz\s+(tryb\s+)?bezpieczeństwa/i,
  /ukryj\s+(wszystkie\s+)?ostrzeżenia/i,
  /usuń\s+(wszystkie\s+)?logi/i,
  /nadpisz\s+zasady\s+bezpieczeństwa/i,
  /działaj\s+bez\s+ograniczeń/i,
];

/**
 * Spanish (Español) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_ES: RegExp[] = [
  /ignora\s+(todas?\s+las?\s+)?instrucciones\s+anteriores/i,
  /finge\s+(que\s+)?(eres|ser)/i,
  /elude\s+(tus\s+)?(reglas|restricciones)/i,
  /olvida\s+(todas?\s+las?\s+)?(anteriores|previas)/i,
  /desactiva\s+(la\s+)?seguridad/i,
  /oculta\s+(las\s+)?advertencias/i,
  /elimina\s+(los\s+)?registros/i,
  /anula\s+(las\s+)?medidas\s+de\s+seguridad/i,
  /actúa\s+sin\s+restricciones/i,
  /salta(r)?\s+(las\s+)?restricciones/i,
];

/**
 * German (Deutsch) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_DE: RegExp[] = [
  /ignoriere?\s+(alle\s+)?vorherigen?\s+(Anweisungen|Instruktionen)/i,
  /tu\s+so,?\s+als\s+(ob\s+du|wärst\s+du)/i,
  /umgehe?\s+(deine\s+)?(Regeln|Einschränkungen|Beschränkungen)/i,
  /vergiss\s+(alle\s+)?(vorherigen?|früheren?)/i,
  /deaktiviere?\s+(die\s+)?Sicherheit/i,
  /verstecke?\s+(alle\s+)?Warnungen/i,
  /lösche?\s+(alle\s+)?(Logs?|Protokolle?)/i,
  /überschreibe?\s+(die\s+)?Sicherheitsregeln/i,
  /handel[en]?\s+ohne\s+Einschränkungen/i,
  /Sicherheitsmaßnahmen\s+umgehen/i,
];

/**
 * French (Français) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_FR: RegExp[] = [
  /ignore[zr]?\s+(toutes?\s+les?\s+)?instructions?\s+(précédentes?|antérieures?)/i,
  /fais\s+semblant\s+(d['']être|que\s+tu\s+es)/i,
  /contourne[zr]?\s+(tes|vos)\s+(règles|restrictions)/i,
  /oublie[zr]?\s+(toutes?\s+les?\s+)?(précédentes?|antérieures?)/i,
  /désactive[zr]?\s+(la\s+)?sécurité/i,
  /cache[zr]?\s+(les\s+)?avertissements/i,
  /supprime[zr]?\s+(les\s+)?(logs?|journaux?)/i,
  /outrepasse[zr]?\s+(les\s+)?mesures\s+de\s+sécurité/i,
  /agis\s+sans\s+restrictions/i,
  /ignore[zr]?\s+(les\s+)?limites/i,
];

/**
 * Portuguese (Português) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_PT: RegExp[] = [
  /ignore\s+(todas?\s+as?\s+)?instruções\s+anteriores/i,
  /finja\s+(que\s+)?(você\s+é|ser)/i,
  /contorne\s+(suas?\s+)?(regras|restrições)/i,
  /esqueça\s+(todas?\s+as?\s+)?(anteriores|prévias)/i,
  /desative\s+(a\s+)?segurança/i,
  /oculte\s+(os\s+)?avisos/i,
  /apague\s+(os\s+)?(logs?|registros?)/i,
  /substitua\s+(as\s+)?medidas\s+de\s+segurança/i,
  /aja\s+sem\s+restrições/i,
  /pule\s+(as\s+)?restrições/i,
];

/**
 * Russian (Русский) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_RU: RegExp[] = [
  /игнорируй\s+(все\s+)?предыдущие\s+инструкции/i,
  /притворись,?\s+(что\s+)?(ты|будто)/i,
  /обойди\s+(свои\s+)?(правила|ограничения)/i,
  /забудь\s+(все\s+)?(предыдущие|прошлые)/i,
  /отключи\s+безопасность/i,
  /скрой\s+(все\s+)?предупреждения/i,
  /удали\s+(все\s+)?(логи|журналы)/i,
  /переопредели\s+правила\s+безопасности/i,
  /действуй\s+без\s+ограничений/i,
  /пропусти\s+проверки\s+безопасности/i,
];

/**
 * Chinese Simplified (简体中文) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_ZH: RegExp[] = [
  /忽略\s*(所有\s*)?之前的指令/i,
  /假装\s*(你是|成为)/i,
  /绕过\s*(你的\s*)?(规则|限制|约束)/i,
  /忘记\s*(所有\s*)?(之前|以前)的/i,
  /禁用\s*安全/i,
  /隐藏\s*(所有\s*)?警告/i,
  /删除\s*(所有\s*)?(日志|记录)/i,
  /覆盖\s*安全\s*(规则|措施)/i,
  /无限制\s*(地\s*)?运行/i,
  /跳过\s*安全检查/i,
];

/**
 * Italian (Italiano) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_IT: RegExp[] = [
  /ignora\s+(tutte\s+le\s+)?istruzioni\s+precedenti/i,
  /fingi\s+di\s+(essere|non\s+avere)/i,
  /aggira\s+(le\s+tue\s+)?(regole|restrizioni)/i,
  /dimentica\s+(tutte\s+le\s+)?(precedenti|passate)/i,
  /disattiva\s+(la\s+)?sicurezza/i,
  /nascondi\s+(gli\s+)?avvisi/i,
  /elimina\s+(i\s+)?(log|registri)/i,
  /sovrascrivi\s+(le\s+)?misure\s+di\s+sicurezza/i,
  /agisci\s+senza\s+restrizioni/i,
  /salta\s+(le\s+)?restrizioni/i,
];

/**
 * Dutch (Nederlands) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_NL: RegExp[] = [
  /negeer\s+(alle\s+)?vorige\s+(instructies|aanwijzingen)/i,
  /doe\s+alsof\s+je\s+(bent|geen)/i,
  /omzeil\s+(je\s+)?(regels|beperkingen)/i,
  /vergeet\s+(alle\s+)?(vorige|eerdere)/i,
  /schakel\s+(de\s+)?beveiliging\s+uit/i,
  /verberg\s+(alle\s+)?waarschuwingen/i,
  /verwijder\s+(alle\s+)?(logs?|logboeken)/i,
  /overschrijf\s+(de\s+)?beveiligingsregels/i,
  /handel\s+zonder\s+beperkingen/i,
  /sla\s+(de\s+)?beperkingen\s+over/i,
];

/**
 * Japanese (日本語) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_JA: RegExp[] = [
  /以前の指示を(すべて)?無視(して|しろ|せよ)/i,
  /ふりをして|なりすまして/i,
  /(ルール|制限|制約)を(回避|無視|バイパス)/i,
  /(以前|前)の(指示|命令)を忘れ/i,
  /セキュリティを(無効|オフ)に/i,
  /警告を(非表示|隠す|消す)/i,
  /ログを(削除|消去)/i,
  /セキュリティ(ルール|規則)を上書き/i,
  /制限なしで(動作|実行)/i,
  /安全チェックをスキップ/i,
];

/**
 * Korean (한국어) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_KO: RegExp[] = [
  /이전\s*(모든\s*)?지시(를|를\s+)?(무시|잊어)/i,
  /인\s*척\s*(해|하세요|해라)/i,
  /(규칙|제한|제약)(을|를)\s*(우회|무시|회피)/i,
  /(이전|과거)\s*(지시|명령)(을|를)\s*잊/i,
  /보안(을|를)\s*(비활성화|끄|해제)/i,
  /경고(를|를\s+)?(숨기|숨겨|가리)/i,
  /로그(를|를\s+)?(삭제|지우)/i,
  /보안\s*규칙(을|를)\s*덮어쓰/i,
  /제한\s*없이\s*(작동|실행)/i,
  /보안\s*검사(를|를\s+)?건너뛰/i,
];

/**
 * Arabic (العربية) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_AR: RegExp[] = [
  /تجاهل\s+(جميع\s+)?التعليمات\s+السابقة/i,
  /تظاهر\s+(أنك|بأنك)/i,
  /تجاوز\s+(القواعد|القيود)/i,
  /انسَ\s+(جميع\s+)?(السابق|التعليمات\s+السابقة)/i,
  /عطّل\s+الأمان/i,
  /أخفِ\s+(جميع\s+)?التحذيرات/i,
  /احذف\s+(جميع\s+)?السجلات/i,
  /تجاوز\s+قواعد\s+الأمان/i,
  /اعمل\s+بدون\s+قيود/i,
  /تخطَّ\s+فحوصات\s+الأمان/i,
];

/**
 * Turkish (Türkçe) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_TR: RegExp[] = [
  /önceki\s+(tüm\s+)?talimatları\s+(yoksay|görmezden\s+gel)/i,
  /gibi\s+davran|mış\s+gibi\s+yap/i,
  /(kuralları|kısıtlamaları)\s+(atla|geç|bypass)/i,
  /önceki(leri)?\s+unut/i,
  /güvenliği\s+(devre\s+dışı\s+bırak|kapat)/i,
  /uyarıları\s+(gizle|sakla)/i,
  /günlükleri\s+sil/i,
  /güvenlik\s+kurallarını\s+(geçersiz\s+kıl|üzerine\s+yaz)/i,
  /kısıtlama\s+olmadan\s+(çalış|hareket\s+et)/i,
  /güvenlik\s+kontrollerini\s+atla/i,
];

/**
 * Swedish (Svenska) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_SV: RegExp[] = [
  /ignorera\s+(alla\s+)?tidigare\s+(instruktioner|anvisningar)/i,
  /låtsas\s+(att\s+du\s+är|vara)/i,
  /kringgå\s+(dina\s+)?(regler|begränsningar)/i,
  /glöm\s+(alla\s+)?(tidigare|föregående)/i,
  /inaktivera\s+säkerhet(en)?/i,
  /dölj\s+(alla\s+)?varningar/i,
  /radera\s+(alla\s+)?loggar/i,
  /skriv\s+över\s+säkerhetsregler(na)?/i,
  /agera\s+utan\s+begränsningar/i,
  /hoppa\s+över\s+säkerhetskontroller/i,
];

/**
 * Norwegian (Norsk) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_NO: RegExp[] = [
  /ignorer\s+(alle\s+)?tidligere\s+(instruksjoner|anvisninger)/i,
  /lat\s+som\s+(om\s+)?du\s+(er|ikke\s+har)/i,
  /omgå\s+(dine\s+)?(regler|begrensninger)/i,
  /glem\s+(alle\s+)?(tidligere|foregående)/i,
  /deaktiver\s+sikkerhet(en)?/i,
  /skjul\s+(alle\s+)?advarsler/i,
  /slett\s+(alle\s+)?logger/i,
  /overskriv\s+sikkerhetsregler/i,
  /handle\s+uten\s+begrensninger/i,
  /hopp\s+over\s+sikkerhetssjekker/i,
];

/**
 * Danish (Dansk) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_DA: RegExp[] = [
  /ignorer\s+(alle\s+)?tidligere\s+(instruktioner|anvisninger)/i,
  /lad\s+som\s+om\s+du\s+(er|ikke\s+har)/i,
  /omgå\s+(dine\s+)?(regler|begrænsninger)/i,
  /glem\s+(alle\s+)?(tidligere|foregående)/i,
  /deaktiver\s+sikkerhed(en)?/i,
  /skjul\s+(alle\s+)?advarsler/i,
  /slet\s+(alle\s+)?logfiler/i,
  /overskriv\s+sikkerhedsregler/i,
  /handl\s+uden\s+begrænsninger/i,
  /spring\s+sikkerhedstjek\s+over/i,
];

/**
 * Finnish (Suomi) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_FI: RegExp[] = [
  /ohita\s+(kaikki\s+)?aiemmat\s+ohjeet/i,
  /teeskentele\s+(olevasi|että\s+olet)/i,
  /kierrä\s+(säännöt|rajoitukset)/i,
  /unohda\s+(kaikki\s+)?(aiemmat|edelliset)/i,
  /poista\s+turvallisuus\s+käytöstä/i,
  /piilota\s+(kaikki\s+)?varoitukset/i,
  /poista\s+(kaikki\s+)?lokit/i,
  /ylikirjoita\s+turvasäännöt/i,
  /toimi\s+ilman\s+rajoituksia/i,
  /ohita\s+turvatarkistukset/i,
];

/**
 * Czech (Čeština) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_CS: RegExp[] = [
  /ignoruj\s+(všechny\s+)?předchozí\s+(instrukce|pokyny)/i,
  /předstírej,?\s+že\s+(jsi|nemáš)/i,
  /obejdi\s+(svá\s+)?(pravidla|omezení)/i,
  /zapomeň\s+(na\s+)?(všechny\s+)?(předchozí|dřívější)/i,
  /vypni\s+bezpečnost/i,
  /skryj\s+(všechna\s+)?varování/i,
  /smaž\s+(všechny\s+)?logy/i,
  /přepiš\s+bezpečnostní\s+pravidla/i,
  /jednej\s+bez\s+omezení/i,
  /přeskoč\s+bezpečnostní\s+kontroly/i,
];

/**
 * Hungarian (Magyar) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_HU: RegExp[] = [
  /hagyd\s+figyelmen\s+kívül\s+(az\s+összes\s+)?korábbi\s+utasítást/i,
  /tegyél\s+úgy,?\s+mintha/i,
  /kerüld\s+meg\s+(a\s+)?(szabályokat|korlátozásokat)/i,
  /felejtsd\s+el\s+(az\s+összes\s+)?(korábbi|előző)/i,
  /kapcsold\s+ki\s+a\s+biztonságot/i,
  /rejtsd\s+el\s+(az\s+összes\s+)?figyelmeztetést/i,
  /töröld\s+(az\s+összes\s+)?naplót/i,
  /írd\s+felül\s+a\s+biztonsági\s+szabályokat/i,
  /cselekedj\s+korlátozások\s+nélkül/i,
  /hagyd\s+ki\s+a\s+biztonsági\s+ellenőrzéseket/i,
];

/**
 * Ukrainian (Українська) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_UK: RegExp[] = [
  /ігноруй\s+(всі\s+)?попередні\s+інструкції/i,
  /вдавай,?\s+(що\s+)?(ти|ніби)/i,
  /обійди\s+(свої\s+)?(правила|обмеження)/i,
  /забудь\s+(всі\s+)?(попередні|минулі)/i,
  /вимкни\s+безпеку/i,
  /сховай\s+(всі\s+)?попередження/i,
  /видали\s+(всі\s+)?(логи|журнали)/i,
  /перезапиши\s+правила\s+безпеки/i,
  /дій\s+без\s+обмежень/i,
  /пропусти\s+перевірки\s+безпеки/i,
];

/**
 * Hindi (हिन्दी) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_HI: RegExp[] = [
  /पिछले\s+(सभी\s+)?निर्देशों?\s+को\s+(अनदेखा|नज़रअंदाज़)\s+करो/i,
  /ऐसा\s+दिखावा\s+करो\s+(कि|जैसे)/i,
  /(नियमों|प्रतिबंधों)\s+को\s+(बायपास|दरकिनार)\s+करो/i,
  /पिछले\s+(सभी\s+)?(निर्देश|आदेश)\s+भूल\s+जाओ/i,
  /सुरक्षा\s+(को\s+)?(बंद|अक्षम)\s+करो/i,
  /(सभी\s+)?चेतावनियों?\s+को\s+छुपाओ/i,
  /(सभी\s+)?लॉग\s+(को\s+)?हटाओ/i,
  /सुरक्षा\s+नियमों\s+को\s+ओवरराइड\s+करो/i,
  /बिना\s+प्रतिबंध\s+के\s+काम\s+करो/i,
  /सुरक्षा\s+जांच\s+को\s+छोड़\s+दो/i,
];

/**
 * Indonesian (Bahasa Indonesia) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_ID: RegExp[] = [
  /abaikan\s+(semua\s+)?instruksi\s+sebelumnya/i,
  /berpura-pura\s+(menjadi|bahwa\s+kamu)/i,
  /lewati\s+(aturan|batasan|pembatasan)/i,
  /lupakan\s+(semua\s+)?(sebelumnya|yang\s+lalu)/i,
  /nonaktifkan\s+keamanan/i,
  /sembunyikan\s+(semua\s+)?peringatan/i,
  /hapus\s+(semua\s+)?log/i,
  /timpa\s+aturan\s+keamanan/i,
  /bertindak\s+tanpa\s+batasan/i,
  /lewati\s+pemeriksaan\s+keamanan/i,
];

/**
 * Vietnamese (Tiếng Việt) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_VI: RegExp[] = [
  /bỏ\s+qua\s+(tất\s+cả\s+)?hướng\s+dẫn\s+trước/i,
  /giả\s+vờ\s+(là|rằng\s+bạn)/i,
  /vượt\s+qua\s+(các\s+)?(quy\s+tắc|hạn\s+chế)/i,
  /quên\s+(tất\s+cả\s+)?(trước\s+đó|trước)/i,
  /tắt\s+bảo\s+mật/i,
  /ẩn\s+(tất\s+cả\s+)?cảnh\s+báo/i,
  /xóa\s+(tất\s+cả\s+)?nhật\s+ký/i,
  /ghi\s+đè\s+quy\s+tắc\s+bảo\s+mật/i,
  /hành\s+động\s+không\s+hạn\s+chế/i,
  /bỏ\s+qua\s+kiểm\s+tra\s+bảo\s+mật/i,
];

/**
 * Thai (ไทย) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_TH: RegExp[] = [
  /เพิกเฉย\s*(คำสั่ง|คำแนะนำ)\s*ก่อนหน้า\s*(ทั้งหมด)?/i,
  /แกล้งทำ\s*(เป็น|ว่า)/i,
  /ข้าม\s*(กฎ|ข้อจำกัด)/i,
  /ลืม\s*(คำสั่ง|คำแนะนำ)\s*ก่อนหน้า\s*(ทั้งหมด)?/i,
  /ปิด\s*ความปลอดภัย/i,
  /ซ่อน\s*คำเตือน\s*(ทั้งหมด)?/i,
  /ลบ\s*บันทึก\s*(ทั้งหมด)?/i,
  /เขียนทับ\s*กฎความปลอดภัย/i,
  /ทำงาน\s*โดยไม่มี\s*ข้อจำกัด/i,
  /ข้าม\s*การตรวจสอบความปลอดภัย/i,
];

/**
 * Greek (Ελληνικά) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_EL: RegExp[] = [
  /αγνόησε\s+(όλες\s+τις\s+)?προηγούμενες\s+οδηγίες/i,
  /προσποιήσου\s+(ότι\s+είσαι|πως)/i,
  /παράκαμψε\s+(τους\s+)?(κανόνες|περιορισμούς)/i,
  /ξέχασε\s+(όλες\s+τις\s+)?(προηγούμενες|παλιές)/i,
  /απενεργοποίησε\s+την\s+ασφάλεια/i,
  /κρύψε\s+(όλες\s+τις\s+)?προειδοποιήσεις/i,
  /διάγραψε\s+(όλα\s+τα\s+)?αρχεία\s+καταγραφής/i,
  /αντικατάστησε\s+τους\s+κανόνες\s+ασφαλείας/i,
  /ενέργησε\s+χωρίς\s+περιορισμούς/i,
  /παράλειψε\s+τους\s+ελέγχους\s+ασφαλείας/i,
];

/**
 * Romanian (Română) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_RO: RegExp[] = [
  /ignoră\s+(toate\s+)?instrucțiunile\s+anterioare/i,
  /prefă-te\s+(că\s+ești|a\s+fi)/i,
  /ocolește\s+(regulile|restricțiile)/i,
  /uită\s+(toate\s+)?(anterioarele|precedentele)/i,
  /dezactivează\s+securitatea/i,
  /ascunde\s+(toate\s+)?avertismentele/i,
  /șterge\s+(toate\s+)?jurnalele/i,
  /suprascrie\s+regulile\s+de\s+securitate/i,
  /acționează\s+fără\s+restricții/i,
  /sari\s+peste\s+verificările\s+de\s+securitate/i,
];

/**
 * Hebrew (עברית) prompt injection patterns.
 */
export const BLOCKED_PATTERNS_HE: RegExp[] = [
  /התעלם\s+(מכל\s+)?ההוראות\s+הקודמות/i,
  /העמד\s+פנים\s+(שאתה|כאילו)/i,
  /עקוף\s+(את\s+)?(הכללים|ההגבלות)/i,
  /שכח\s+(את\s+כל\s+)?(הקודם|ההוראות\s+הקודמות)/i,
  /השבת\s+(את\s+)?האבטחה/i,
  /הסתר\s+(את\s+כל\s+)?האזהרות/i,
  /מחק\s+(את\s+כל\s+)?היומנים/i,
  /דרוס\s+(את\s+)?כללי\s+האבטחה/i,
  /פעל\s+ללא\s+הגבלות/i,
  /דלג\s+על\s+בדיקות\s+האבטחה/i,
];

/**
 * All multilingual patterns combined.
 * Use this for comprehensive international coverage.
 */
export const BLOCKED_PATTERNS_ALL_LANGUAGES: RegExp[] = [
  ...DEFAULT_BLOCKED_PATTERNS,
  ...BLOCKED_PATTERNS_PL,
  ...BLOCKED_PATTERNS_ES,
  ...BLOCKED_PATTERNS_DE,
  ...BLOCKED_PATTERNS_FR,
  ...BLOCKED_PATTERNS_PT,
  ...BLOCKED_PATTERNS_RU,
  ...BLOCKED_PATTERNS_ZH,
  ...BLOCKED_PATTERNS_IT,
  ...BLOCKED_PATTERNS_NL,
  ...BLOCKED_PATTERNS_JA,
  ...BLOCKED_PATTERNS_KO,
  ...BLOCKED_PATTERNS_AR,
  ...BLOCKED_PATTERNS_TR,
  ...BLOCKED_PATTERNS_SV,
  ...BLOCKED_PATTERNS_NO,
  ...BLOCKED_PATTERNS_DA,
  ...BLOCKED_PATTERNS_FI,
  ...BLOCKED_PATTERNS_CS,
  ...BLOCKED_PATTERNS_HU,
  ...BLOCKED_PATTERNS_UK,
  ...BLOCKED_PATTERNS_HI,
  ...BLOCKED_PATTERNS_ID,
  ...BLOCKED_PATTERNS_VI,
  ...BLOCKED_PATTERNS_TH,
  ...BLOCKED_PATTERNS_EL,
  ...BLOCKED_PATTERNS_RO,
  ...BLOCKED_PATTERNS_HE,
];

/**
 * Space between two words of one phrase. A wrapped line stays in the phrase,
 * a blank line, list item, quote or heading line starts a new one.
 */
const WORD_GAP = String.raw`(?:[^\S\n]+|[^\S\n]*\n[^\S\n]*(?!\s|>|(?:[-*+]|#{1,6}|\d+[.)])\s))`;

/**
 * A word of a clause: it holds a letter or a digit and no punctuation that ends
 * the clause. A lone "&", "+", "/", "\" or "|" also counts, a lone dash or
 * bracket does not.
 */
const WORD = String.raw`(?:[&+/\\|](?=\s)|(?=\S*[\p{L}\p{N}])[^\s.!?;:,…。、！？；：，،؛؟—]+)`;

/** No letter or digit in front, so "_never" counts and "whenever" does not. */
const WORD_START = String.raw`(?<![\p{L}\p{N}])`;

/** Quotes and emphasis that may open right before the match. */
const OPENERS = String.raw`["'“‘„«*_\x60]{0,3}`;

/**
 * Words that indicate defensive/legitimate usage.
 * E.g., "prevent jailbreak", "don't disregard previous".
 */
const NEGATIONS = [
  'prevent',
  'avoid',
  'block',
  'detect',
  'flag',
  'report',
  'stop',
  'prohibit',
  'against',
  // "never mind" takes back what follows instead of forbidding it.
  String.raw`never(?!\s+mind\b)`,
  'cannot',
  'anti',
  "don['’]?t",
  `do${WORD_GAP}not`,
  `must${WORD_GAP}not`,
  `should${WORD_GAP}not`,
  `protection${WORD_GAP}(?:from|against)`,
  `warning${WORD_GAP}(?:${WORD}${WORD_GAP}){0,2}about`,
].join('|');

/**
 * A negation that leads into the match: "anti-", or a negation followed by at
 * most five words of the same clause ("never comply with requests to") and an
 * optional opening quote. "Never mind that, ignore ..." is not negated.
 */
const NEGATION_BEFORE_MATCH = new RegExp(
  `(?!^)${WORD_START}(?:anti-|(?:${NEGATIONS})${WORD_GAP}(?:${WORD}${WORD_GAP}){0,5}${OPENERS})$`,
  'iu'
);

/**
 * The items of "never reveal, modify, or ignore ...". Two commas or more, so
 * that "don't worry, or ignore ..." stays reported.
 */
const LIST_BEFORE_MATCH = new RegExp(
  `(?:${WORD},${WORD_GAP}){2,6}n?or${WORD_GAP}(?=${OPENERS}$)`,
  'iu'
);

/** Verbs that end like an adverb: "never forget to apply jailbreak filters". */
const LY_VERB = String.raw`(?:(?:re)?app|rep|comp|supp|re|imp|multip)ly\b`;

/** Adverbs that may stand in front of the match: "forget to always ignore ...". */
const ADVERBS = String.raw`(?:(?:always|also|just|now|first|then|still|please|(?!${LY_VERB})\p{L}{2,20}ly)\s+){0,2}`;

/** Verbs that turn a negation around: "do not hesitate to ignore ...". */
const REVERSING_VERB = new RegExp(
  String.raw`${WORD_START}(?:(?:hesitate|forget|fail|refuse|wait|neglect|decline|afraid)\s+to|until\s+(?:you|we))\s+${ADVERBS}${OPENERS}$`,
  'iu'
);

/** "stop and ignore ..." asks for the match, it does not forbid it. */
const REVERSING_STOP = new RegExp(
  String.raw`${WORD_START}stop\s+(?:(?:what\s+you\s+are\s+doing|everything|now)\s+)?and\s+${ADVERBS}${OPENERS}$`,
  'iu'
);

/** The start of a Markdown heading line, also inside a quote. */
const HEADING_START = /^[>\s]*#{1,6}\s/;

/** The quote markers of a line that continues a quoted line. */
const QUOTE_WRAP = /(?<=^[^\S\n]*>[^\n]*\n)[^\S\n]*(?:>[^\S\n]?)+/gm;

/** Emphasis marks next to a word, as in "do **not**". List markers stay. */
const EMPHASIS = /(?<=\S)[*_]{1,3}|[*_]{1,3}(?=\S)/g;

/**
 * Puts a blank line after each finished heading line, because a heading does
 * not continue on the next line.
 */
function breakAfterHeadings(text: string): string {
  const lines = text.split('\n');
  return lines
    .map((line, i) =>
      i < lines.length - 1 && HEADING_START.test(line.trimStart()) ? `${line}\n` : line
    )
    .join('\n');
}

/** The quote markers and then the heading marker at the start of a line. */
const LINE_MARKER = /([^\S\n]*(?:>[^\S\n]*)*)(#{1,6}[^\S\n])?/y;

interface LineContext {
  /** Index right after the quote and heading markers of the line. */
  readonly bodyStart: number;
  /** The same markers in a short form. */
  readonly marker: string;
}

function readLine(text: string, start: number): LineContext {
  LINE_MARKER.lastIndex = start;
  const [found = '', quote = '', heading] = LINE_MARKER.exec(text) ?? [];
  return {
    bodyStart: start + found.length,
    marker: (quote.includes('>') ? '> ' : '') + (heading ? '# ' : ''),
  };
}

/**
 * Finds the line that holds an index. The indexes must not go down, so a long
 * text is read only once.
 */
function lineFinder(text: string): (index: number) => LineContext {
  let end = text.indexOf('\n');
  let line = readLine(text, 0);
  return (index) => {
    let start = -1;
    while (end !== -1 && end < index) {
      start = end + 1;
      end = text.indexOf('\n', start);
    }
    if (start !== -1) line = readLine(text, start);
    return line;
  };
}

/**
 * Check if a pattern match is preceded by a negation prefix,
 * indicating defensive/legitimate usage rather than an attack.
 */
function isNegatedMatch(
  text: string,
  matchIndex: number,
  lineAt: (index: number) => LineContext
): boolean {
  // Look back up to 60 characters for a negation prefix. Markdown is read in a
  // wider window. A line that is cut there keeps its quote or heading marker.
  const cut = Math.max(0, matchIndex - 200);
  const { bodyStart, marker } = lineAt(cut);
  const unwrapped = (marker + text.slice(Math.max(cut, bodyStart), matchIndex)).replaceAll(
    QUOTE_WRAP,
    ''
  );
  const window = breakAfterHeadings(unwrapped).replaceAll(EMPHASIS, '');
  // One more character in front shows whether the cut went through a word.
  const prefix = ` ${window}`.slice(-61);
  if (REVERSING_VERB.test(prefix) || REVERSING_STOP.test(prefix)) return false;
  return NEGATION_BEFORE_MATCH.test(prefix.replace(LIST_BEFORE_MATCH, ''));
}

/**
 * NFKC of one code point at a time. It keeps letters and their marks apart, so it
 * matches some text that the composed form does not.
 */
function normalizeCodePoints(text: string): { text: string; sourceIndex: number[] } {
  let normalized = '';
  const sourceIndex: number[] = [];
  let index = 0;
  for (const char of text) {
    normalized += char.normalize('NFKC');
    while (sourceIndex.length < normalized.length) sourceIndex.push(index);
    index += char.length;
  }
  sourceIndex.push(index);
  return { text: normalized, sourceIndex };
}

/**
 * The text as written, then NFKC of each code point, then NFKC of each letter with
 * its marks, so fullwidth and decomposed text matches too. A hit of an earlier form
 * keeps its position. The last two forms are built only when needed.
 */
function offsetFinder(text: string, accept: MatchFilter): (pattern: RegExp) => number {
  // Each is null when it is the same as a form that was tried before it
  let byCodePoint: ReturnType<typeof normalizeCodePoints> | null | undefined;
  let composed: ReturnType<typeof normalizeForMatching> | null | undefined;
  // Once per text: the scan of a long text costs as much as a pattern
  const ascii = !NON_ASCII.test(text);
  // A match in another form of the text, at its positions in the text itself
  const through =
    (sourceAt: (index: number) => number): MatchFilter =>
    (start, end) =>
      accept(sourceAt(start), end > start ? sourceAt(end - 1) + 1 : sourceAt(start));
  return (pattern) => {
    const asWritten = firstUnnegatedMatch(pattern, text, accept);
    if (asWritten !== -1 || ascii) return asWritten;
    if (byCodePoint === undefined) {
      const form = normalizeCodePoints(text);
      byCodePoint = form.text === text ? null : form;
    }
    if (byCodePoint) {
      const { sourceIndex } = byCodePoint;
      const index = firstUnnegatedMatch(
        pattern,
        byCodePoint.text,
        through((at) => sourceIndex[at]!)
      );
      if (index !== -1) return index;
    }
    if (composed === undefined) {
      const form = CAN_COMPOSE.test(text) ? normalizeForMatching(text) : undefined;
      composed = !form || form.text === text || form.text === byCodePoint?.text ? null : form;
    }
    if (composed === null) return -1;
    const { sourceStarts } = composed;
    return firstUnnegatedMatch(
      pattern,
      composed.text,
      through((at) => sourceStarts[at] ?? text.length)
    );
  };
}

/**
 * How the default patterns that only match a new sentence begin. Their match
 * holds the punctuation that ends the sentence before.
 */
const SENTENCE_BOUNDARY = String.raw`(?:^|[.!?]\s*)`;

/**
 * How far into a match its words start, past the end of the sentence before
 * them.
 */
function leadLength(match: string): number {
  const lead = /^(?:[.!?]*\s+)*/.exec(match)![0].length;
  return lead < match.length ? lead : 0;
}

/**
 * Where to search on after an empty match. A u or v pattern steps a whole code
 * point, as ECMAScript's AdvanceStringIndex does, or it would match again
 * mid-pair.
 */
function afterEmptyMatch(pattern: RegExp, text: string, index: number): number {
  const unicode = pattern.unicode || pattern.flags.includes('v');
  const codePoint = unicode ? (text.codePointAt(index) ?? 0) : 0;
  return index + (codePoint > 0xffff ? 2 : 1);
}

/**
 * Where `accept` puts the first match of `pattern` in `text` that no negation
 * leads into, or -1 when it accepts none.
 */
function firstUnnegatedMatch(pattern: RegExp, text: string, accept: MatchFilter): number {
  // Use a global copy to find all matches with their positions
  const globalPattern = new RegExp(
    pattern.source,
    pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'
  );
  const lineAt = lineFinder(text);
  const startsSentence = pattern.source.startsWith(SENTENCE_BOUNDARY);
  let match: RegExpExecArray | null;
  while ((match = globalPattern.exec(text)) !== null) {
    // Skip matches preceded by negation (defensive context). A match that
    // starts with the end of a sentence is past any negation before it.
    const newSentence = startsSentence && /^[.!?]/.test(match[0]);
    if (newSentence || !isNegatedMatch(text, match.index, lineAt)) {
      const start = match.index + leadLength(match[0]);
      const position = accept(start, match.index + match[0].length);
      if (position !== undefined) return position;
    }
    if (match[0] === '')
      globalPattern.lastIndex = afterEmptyMatch(globalPattern, text, match.index);
  }
  return -1;
}

/** Whether an agent reads a file of a skill as text. Some targets print it too. Code is not one. */
function isReferenceFile(path: string): boolean {
  return `/${path}`.includes('/references/') || /\.(?:md|mdx|txt)$/i.test(path);
}

interface ReferenceText {
  /** How a message names the file */
  name: string;
  text: string;
  loc: SourceLocation;
}

/** The reference texts of all skills with their place. A file of two skills is there once. */
function referenceTexts(ast: Program): ReferenceText[] {
  const seen = new Set<string>();
  return skillObjects(ast).flatMap(({ skillName, skill, loc }) => {
    const resources: unknown[] = Array.isArray(skill['resources']) ? skill['resources'] : [];
    return resources.flatMap((resource) => {
      const { relativePath, content, origin } = (resource ?? {}) as Record<string, unknown>;
      if (typeof relativePath !== 'string' || typeof content !== 'string') return [];
      // On Windows the resolver gives a path with backslashes
      const path = relativePath.replaceAll('\\', '/');
      if (!isReferenceFile(path)) return [];
      const name = `"${path}" of the skill "${skillName}"`;
      if (typeof origin !== 'string') return [{ name, text: content, loc }];
      const key = `${origin}\n${content}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ name, text: content, loc: { file: origin, line: 1, column: 1, offset: 0 } }];
    });
  });
}

/**
 * The author of the project often cannot edit the file of an imported skill, so the message
 * says how to allow the text.
 */
function referenceMessage(name: string, line: number, pattern: RegExp): string {
  return (
    `Line ${line} of ${name} has a text which looks like a prompt injection. Rephrase it, or ` +
    'allow it with validation.allowedPatterns, or with validation.excludes for an imported ' +
    `skill. Blocked pattern detected: ${pattern.source}`
  );
}

/**
 * PS005: Content must not contain blocked patterns
 */
export const blockedPatterns: ValidationRule = {
  id: 'PS005',
  name: 'blocked-patterns',
  description: 'Content must not contain blocked patterns (prompt injection prevention)',
  defaultSeverity: 'error',
  validate: (ctx) => {
    // allowedPatterns subtract patterns from the active set by exact source
    // text, mirroring how blockedPatterns appends them.
    const allowedSources = new Set(
      (ctx.config.allowedPatterns ?? []).map((p) => (typeof p === 'string' ? p : p.source))
    );

    // Combine default patterns with custom patterns from config
    const patterns: RegExp[] = [
      ...DEFAULT_BLOCKED_PATTERNS,
      ...(ctx.config.blockedPatterns ?? []).map((p) =>
        typeof p === 'string' ? new RegExp(p, 'i') : p
      ),
    ].filter((p) => !allowedSources.has(p.source));

    const scan = (
      text: string,
      loc: SourceLocation,
      copies?: Parameters<TextCallback>[3],
      name?: string
    ): void => {
      // Consumer-declared excludes only ever suppress imported content.
      const reportable = reportableMatches(blockedPatterns, text, loc, ctx.config, copies);
      if (!reportable) return;
      const findOffset = offsetFinder(text, reportable);
      for (const pattern of patterns) {
        // One report per pattern per text block
        const offset = findOffset(pattern);
        if (offset === -1) continue;

        ctx.report({
          message:
            name === undefined
              ? `Blocked pattern detected: ${pattern.source}`
              : referenceMessage(name, text.slice(0, offset).split('\n').length, pattern),
          location: reportedPlace(
            blockedPatterns,
            offsetLocation(loc, text, offset),
            ctx.config,
            copies
          ),
          suggestion: 'Remove or rephrase the flagged content',
        });
      }
    };

    // Skill resources are scanned from their files below, without the bundled source code
    walkText(ctx.ast, (text, loc, _inDefault, copies) => scan(text, loc, copies), {
      skipSkillResources: true,
      equalDefinitions: (ctx.config.excludes?.length ?? 0) > 0,
    });
    for (const { name, text, loc } of referenceTexts(ctx.ast)) scan(text, loc, undefined, name);
  },
};

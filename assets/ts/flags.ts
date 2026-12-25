/* Banderas por código de idioma/curso para la grilla pública de Basenda. */

const LANG_FLAG: Record<string, string> = {
  ady: "🏳️",
  af: "🇿🇦",
  ain: "🇯🇵",
  ak: "🇬🇭",
  am: "🇪🇹",
  ar: "🇸🇦",
  arn: "🇨🇱",
  ay: "🇧🇴",
  az: "🇦🇿",
  be: "🇧🇾",
  bg: "🇧🇬",
  bho: "🇮🇳",
  bn: "🇧🇩",
  br: "🇫🇷",
  bs: "🇧🇦",
  ca: "🇪🇸",
  ceb: "🇵🇭",
  cho: "🇺🇸",
  chr: "🇺🇸",
  cni: "🇵🇪",
  cpp: "🇨🇻",
  cs: "🇨🇿",
  cy: "🏴󠁧󠁢󠁷󠁬󠁳󠁿",
  da: "🇩🇰",
  de: "🇩🇪",
  dv: "🇲🇻",
  dz: "🇧🇹",
  "egyptian-arabic": "🇪🇬",
  el: "🇬🇷",
  ems: "🇺🇸",
  en: "🇬🇧",
  eo: "🌍",
  et: "🇪🇪",
  eu: "🇪🇸",
  fa: "🇮🇷",
  ff: "🇸🇳",
  fi: "🇫🇮",
  fj: "🇫🇯",
  fo: "🇫🇴",
  fr: "🇫🇷",
  fy: "🇳🇱",
  ga: "🇮🇪",
  gd: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
  gl: "🇪🇸",
  gn: "🇵🇾",
  gu: "🇮🇳",
  guc: "🇨🇴",
  gv: "🇮🇲",
  ha: "🇳🇬",
  haw: "🇺🇸",
  he: "🇮🇱",
  hi: "🇮🇳",
  "hns-sr": "🇸🇷",
  hr: "🇭🇷",
  ht: "🇭🇹",
  hu: "🇭🇺",
  hy: "🇦🇲",
  ia: "🌐",
  id: "🇮🇩",
  ig: "🇳🇬",
  is: "🇮🇸",
  isv: "🌐",
  it: "🇮🇹",
  iu: "🇨🇦",
  ja: "🇯🇵",
  jv: "🇮🇩",
  ka: "🇬🇪",
  kichwa: "🇪🇨",
  kk: "🇰🇿",
  kl: "🇬🇱",
  km: "🇰🇭",
  kn: "🇮🇳",
  ko: "🇰🇷",
  kqn: "🇿🇲",
  ku: "🇮🇶",
  kuz: "🇨🇱",
  kw: "🇬🇧",
  ky: "🇰🇬",
  la: "🏛️",
  lad: "🌐",
  lb: "🇱🇺",
  lg: "🇺🇬",
  lkt: "🇺🇸",
  ln: "🇨🇩",
  lo: "🇱🇦",
  lt: "🇱🇹",
  lv: "🇱🇻",
  mg: "🇲🇬",
  mh: "🇲🇭",
  mi: "🇳🇿",
  mk: "🇲🇰",
  ml: "🇮🇳",
  mn: "🇲🇳",
  mnk: "🇬🇲",
  mr: "🇮🇳",
  ms: "🇲🇾",
  mt: "🇲🇹",
  mus: "🇺🇸",
  my: "🇲🇲",
  nah: "🇲🇽",
  ne: "🇳🇵",
  neolatino: "🌐",
  nl: "🇳🇱",
  no: "🇳🇴",
  nv: "🇺🇸",
  ny: "🇲🇼",
  oc: "🇫🇷",
  om: "🇪🇹",
  os: "🇬🇪",
  pa: "🇮🇳",
  pap: "🇨🇼",
  pas: "🌐",
  pasifika: "🌊",
  pi: "🇮🇳",
  pl: "🇵🇱",
  pot: "🇺🇸",
  ps: "🇦🇫",
  pt: "🇵🇹",
  pue: "🇦🇷",
  quy: "🇵🇪",
  rap: "🇨🇱",
  ro: "🇷🇴",
  ru: "🇷🇺",
  rw: "🇷🇼",
  sa: "🇮🇳",
  sco: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
  si: "🇱🇰",
  sk: "🇸🇰",
  sl: "🇸🇮",
  sm: "🇼🇸",
  sn: "🇿🇼",
  snk: "🇲🇱",
  so: "🇸🇴",
  sq: "🇦🇱",
  sr: "🇷🇸",
  srn: "🇸🇷",
  su: "🇮🇩",
  sv: "🇸🇪",
  sw: "🇹🇿",
  ta: "🇮🇳",
  te: "🇮🇳",
  tet: "🇹🇱",
  tg: "🇹🇯",
  th: "🇹🇭",
  ti: "🇪🇷",
  tk: "🇹🇲",
  tkl: "🇹🇰",
  tl: "🇵🇭",
  to: "🇹🇴",
  tr: "🇹🇷",
  tt: "🇷🇺",
  tvl: "🇹🇻",
  ty: "🇵🇫",
  ug: "🌐",
  uk: "🇺🇦",
  ur: "🇵🇰",
  uz: "🇺🇿",
  vi: "🇻🇳",
  wo: "🇸🇳",
  xh: "🇿🇦",
  yi: "🌐",
  yo: "🇳🇬",
  zh: "🇨🇳",
  zu: "🇿🇦",
};

export function langFlag(slug: string, targetLang?: string): string {
  return LANG_FLAG[slug] ?? (targetLang ? LANG_FLAG[targetLang] : undefined) ?? "🌐";
}

export function basenjiIconSvg(size = 26): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 512 512");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.style.borderRadius = "6px";
  svg.style.flexShrink = "0";
  svg.innerHTML = `
    <rect width="512" height="512" rx="112" fill="#F6F3EC"/>
    <path d="M166 206 L124 72 C120 58 136 50 148 58 L226 126 Z" fill="#C85A28" stroke="#3A2318" stroke-width="14" stroke-linejoin="round"/>
    <path d="M346 206 L388 72 C392 58 376 50 364 58 L286 126 Z" fill="#C85A28" stroke="#3A2318" stroke-width="14" stroke-linejoin="round"/>
    <path d="M174 186 L142 86 L206 140 Z" fill="#E88A55"/>
    <path d="M338 186 L370 86 L306 140 Z" fill="#E88A55"/>
    <path d="M168 196 C168 136 208 116 256 116 C304 116 344 136 344 196 C344 234 324 256 304 268 L302 308 C301 324 282 334 256 334 C230 334 211 324 210 308 L208 268 C188 256 168 234 168 196 Z" fill="#C85A28" stroke="#3A2318" stroke-width="14" stroke-linejoin="round"/>
    <path d="M256 138 C262 138 265 184 274 214 C288 232 296 256 294 288 C292 312 276 324 256 324 C236 324 220 312 218 288 C216 256 224 232 238 214 C247 184 250 138 256 138 Z" fill="#FBF9F5"/>
    <ellipse cx="212" cy="198" rx="13" ry="10" fill="#3A2318"/>
    <ellipse cx="300" cy="198" rx="13" ry="10" fill="#3A2318"/>
    <path d="M236 258 C236 248 276 248 276 258 C276 270 264 278 256 278 C248 278 236 270 236 258 Z" fill="#3A2318"/>
    <path d="M256 278 L256 294" stroke="#3A2318" stroke-width="8" stroke-linecap="round"/>
    <path d="M226 292 C236 306 250 305 256 294 C262 305 276 306 286 292" fill="none" stroke="#3A2318" stroke-width="8" stroke-linecap="round"/>
    <path d="M196 336 Q256 358 316 336 L322 362 Q256 386 190 362 Z" fill="#A5C4D4" stroke="#3A2318" stroke-width="12" stroke-linejoin="round"/>
    <circle cx="256" cy="402" r="36" fill="#A5C4D4" stroke="#3A2318" stroke-width="12"/>
    <text x="256" y="416" text-anchor="middle" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="42" fill="#3A2318">B</text>
  `;
  return svg;
}

export function basenjiLogoSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 640 480");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Logotipo de Basenda");
  svg.style.width = "100%";
  svg.style.maxWidth = "220px";
  svg.style.height = "auto";
  svg.style.borderRadius = "18px";
  svg.style.display = "block";
  svg.innerHTML = `
    <rect width="640" height="480" rx="32" fill="#F6F3EC"/>
    <path d="M398 254 C438 228 452 264 426 284 C408 298 392 280 404 266 C412 257 424 264 420 274" fill="none" stroke="#3A2318" stroke-width="11" stroke-linecap="round"/>
    <path d="M254 252 L250 330 C250 338 266 338 268 330 L274 274" fill="#C85A28" stroke="#3A2318" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M386 252 L390 330 C390 338 374 338 372 330 L366 274" fill="#C85A28" stroke="#3A2318" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M242 224 C242 204 398 204 398 224 L402 288 C402 314 374 328 320 328 C266 328 238 314 238 288 Z" fill="#C85A28" stroke="#3A2318" stroke-width="10" stroke-linejoin="round"/>
    <path d="M286 232 C286 276 300 318 320 318 C340 318 354 276 354 232 Z" fill="#FBF9F5"/>
    <path d="M262 146 L230 56 C227 46 239 40 248 46 L302 92 Z" fill="#C85A28" stroke="#3A2318" stroke-width="10" stroke-linejoin="round"/>
    <path d="M378 146 L410 56 C413 46 401 40 392 46 L338 92 Z" fill="#C85A28" stroke="#3A2318" stroke-width="10" stroke-linejoin="round"/>
    <path d="M268 132 L244 68 L288 102 Z" fill="#E88A55"/>
    <path d="M372 132 L396 68 L352 102 Z" fill="#E88A55"/>
    <path d="M262 138 C262 94 288 80 320 80 C352 80 378 94 378 138 C378 164 364 180 350 188 L348 216 C347 228 335 236 320 236 C305 236 293 228 292 216 L290 188 C276 180 262 164 262 138 Z" fill="#C85A28" stroke="#3A2318" stroke-width="10" stroke-linejoin="round"/>
    <path d="M294 102 Q308 108 318 102" fill="none" stroke="#3A2318" stroke-width="4.5" stroke-linecap="round" opacity="0.65"/>
    <path d="M346 102 Q332 108 322 102" fill="none" stroke="#3A2318" stroke-width="4.5" stroke-linecap="round" opacity="0.65"/>
    <path d="M320 96 C324 96 326 128 332 148 C341 160 346 178 345 200 C344 218 334 228 320 228 C306 228 296 218 295 200 C294 178 299 160 308 148 C314 128 316 96 320 96 Z" fill="#FBF9F5"/>
    <ellipse cx="290" cy="140" rx="9" ry="7" fill="#3A2318"/>
    <ellipse cx="350" cy="140" rx="9" ry="7" fill="#3A2318"/>
    <path d="M306 180 C306 174 334 174 334 180 C334 188 326 194 320 194 C314 194 306 188 306 180 Z" fill="#3A2318"/>
    <path d="M320 194 L320 205 M301 204 C308 213 316 212 320 205 C324 212 332 213 339 204" fill="none" stroke="#3A2318" stroke-width="6" stroke-linecap="round"/>
    <path d="M278 234 Q320 248 362 234 L366 252 Q320 268 274 252 Z" fill="#A5C4D4" stroke="#3A2318" stroke-width="9" stroke-linejoin="round"/>
    <circle cx="320" cy="278" r="24" fill="#A5C4D4" stroke="#3A2318" stroke-width="9"/>
    <text x="320" y="287" text-anchor="middle" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="28" fill="#3A2318">B</text>
    <text x="320" y="424" text-anchor="middle" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="88" letter-spacing="-2" fill="#3A2318">Basenda</text>
  `;
  return svg;
}

"use client";
// The sample's stand-in creator: a flat illustration at golden hour by the cricket nets.
// `level` (0..1) opens the mouth and nudges the head while she talks. Placeholder until a real clip is recorded.

export function Creator({ level, speaking }: { level: number; speaking: boolean }) {
  const mouthRy = 3 + level * 17;
  const bob = speaking ? level * 4 : 0;
  return (
    <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1c2742" />
          <stop offset="0.45" stopColor="#7a4a52" />
          <stop offset="0.75" stopColor="#d9824a" />
          <stop offset="1" stopColor="#f0a85c" />
        </linearGradient>
        <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffe2a6" stopOpacity="0.95" />
          <stop offset="0.35" stopColor="#ffbf72" stopOpacity="0.45" />
          <stop offset="1" stopColor="#ff9a52" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3d4a2c" />
          <stop offset="1" stopColor="#1b2214" />
        </linearGradient>
        <pattern id="net" width="34" height="34" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0H34M0 0V34" stroke="#f6e6cf" strokeWidth="1.3" strokeOpacity="0.28" />
        </pattern>
        <filter id="dof" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter id="bokeh">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        <linearGradient id="skin" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9a5f3e" />
          <stop offset="0.55" stopColor="#b5734c" />
          <stop offset="1" stopColor="#d79466" />
        </linearGradient>
        <linearGradient id="tee" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#15474d" />
          <stop offset="0.6" stopColor="#1d5d63" />
          <stop offset="1" stopColor="#2c7b7f" />
        </linearGradient>
        <linearGradient id="hair" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#120d0b" />
          <stop offset="1" stopColor="#2a1d17" />
        </linearGradient>
        <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75">
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.55" />
        </radialGradient>
      </defs>

      {/* background, out of focus */}
      <g filter="url(#dof)">
        <rect width="1600" height="900" fill="url(#sky)" />
        <circle cx="1230" cy="330" r="420" fill="url(#sun)" />
        <rect x="0" y="590" width="1600" height="310" fill="url(#ground)" />
        {/* practice nets: posts + mesh */}
        <g opacity="0.85">
          <rect x="140" y="250" width="8" height="380" fill="#2a2420" />
          <rect x="560" y="230" width="8" height="400" fill="#2a2420" />
          <rect x="1180" y="240" width="8" height="390" fill="#2a2420" />
          <rect x="1460" y="260" width="8" height="370" fill="#2a2420" />
          <path d="M144 255 L564 235 L564 630 L144 630Z" fill="url(#net)" />
          <path d="M1184 245 L1464 265 L1464 630 L1184 630Z" fill="url(#net)" />
          <path d="M144 255 Q354 270 564 235 M1184 245 Q1324 262 1464 265" stroke="#f6e6cf" strokeOpacity="0.35" strokeWidth="3" fill="none" />
        </g>
        <rect x="0" y="600" width="1600" height="10" fill="#e8d6a8" opacity="0.18" />
      </g>
      <g filter="url(#bokeh)" opacity="0.55">
        <circle cx="1320" cy="210" r="34" fill="#ffd9a0" />
        <circle cx="1410" cy="420" r="22" fill="#ffe3b8" />
        <circle cx="240" cy="180" r="26" fill="#ffcf98" />
        <circle cx="1080" cy="140" r="18" fill="#fff0d0" />
      </g>

      {/* the creator */}
      <g transform={`translate(0 ${bob.toFixed(2)})`} style={{ transition: "transform 90ms linear" }}>
        {/* hair behind */}
        <path d="M672 380 C660 520 650 640 690 720 L910 720 C950 640 940 520 928 380 Z" fill="url(#hair)" />
        {/* torso */}
        <path d="M470 900 C480 760 560 690 700 668 L900 668 C1040 690 1120 760 1130 900 Z" fill="url(#tee)" />
        <path d="M735 668 L800 740 L865 668" fill="none" stroke="#0f3a3e" strokeWidth="10" strokeLinejoin="round" />
        <path d="M600 700 C640 820 650 860 655 900" stroke="#ffffff" strokeOpacity="0.07" strokeWidth="18" fill="none" />
        {/* lav mic on the collar */}
        <rect x="858" y="700" width="16" height="26" rx="6" fill="#0c0c0c" />
        <path d="M866 726 C870 780 880 830 900 900" stroke="#0c0c0c" strokeWidth="3" fill="none" />
        {/* neck */}
        <path d="M752 540 L848 540 L856 672 C830 700 770 700 744 672 Z" fill="#9c6140" />
        {/* ears */}
        <ellipse cx="684" cy="448" rx="18" ry="30" fill="#a86846" />
        <ellipse cx="916" cy="448" rx="18" ry="30" fill="#cf8b5d" />
        <circle cx="684" cy="482" r="5" fill="#f3d27a" />
        <circle cx="916" cy="482" r="5" fill="#f3d27a" />
        {/* head */}
        <ellipse cx="800" cy="440" rx="118" ry="142" fill="url(#skin)" />
        {/* hair top */}
        <path d="M676 420 C670 320 730 280 806 282 C880 284 934 330 926 424 C906 372 870 340 820 334 C790 352 744 372 676 420 Z" fill="url(#hair)" />
        {/* brows */}
        <path d="M738 398 Q760 386 782 396" stroke="#24160f" strokeWidth="7" strokeLinecap="round" fill="none" />
        <path d="M818 396 Q842 386 864 398" stroke="#24160f" strokeWidth="7" strokeLinecap="round" fill="none" />
        {/* eyes */}
        <g className="blink" style={{ transformBox: "fill-box", transformOrigin: "center", animation: "blink 4.6s infinite" }}>
          <ellipse cx="760" cy="432" rx="10" ry="12" fill="#1a110c" />
          <ellipse cx="840" cy="432" rx="10" ry="12" fill="#1a110c" />
          <circle cx="763" cy="428" r="3" fill="#fff" opacity="0.8" />
          <circle cx="843" cy="428" r="3" fill="#fff" opacity="0.8" />
        </g>
        {/* nose + cheeks */}
        <path d="M800 440 Q794 474 784 482 Q796 490 812 484" stroke="#8a5234" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.8" />
        <ellipse cx="732" cy="486" rx="24" ry="12" fill="#e07b63" opacity="0.22" />
        <ellipse cx="868" cy="486" rx="24" ry="12" fill="#e07b63" opacity="0.22" />
        {/* mouth */}
        <ellipse cx="800" cy="522" rx={24 - level * 4} ry={mouthRy} fill="#4a1a1a" style={{ transition: "ry 70ms linear, rx 70ms linear" }} />
        {level > 0.35 && <rect x="784" y={522 - mouthRy + 1} width="32" height="5" rx="2" fill="#f4eee8" opacity="0.85" />}
        <path d={`M772 ${520 - mouthRy * 0.15} Q800 ${528 + mouthRy * 0.2} 828 ${520 - mouthRy * 0.15}`} stroke="#6e2c25" strokeWidth="3" fill="none" opacity="0.6" />
        {/* rim light from the sun side */}
        <path d="M900 360 C930 420 928 500 890 560" stroke="#ffd29a" strokeOpacity="0.35" strokeWidth="10" fill="none" strokeLinecap="round" />
      </g>
      <rect width="1600" height="900" fill="url(#vignette)" />
    </svg>
  );
}

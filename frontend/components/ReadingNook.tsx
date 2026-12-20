/** A bookplate for the library and its entrances. All the inks come from the
 * existing cloth bindings and spine colours, including their dark variants. */
export default function ReadingNook() {
  return (
    <svg className="reading-nook" aria-hidden="true" viewBox="0 0 360 168"
      xmlns="http://www.w3.org/2000/svg" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {/* Arched window, distant hills and swallows */}
      <path d="M97 148V86a81 81 0 0 1 162 0v62" stroke="var(--color-spine-c)" strokeWidth="1.5" opacity=".6"/>
      <path d="M104 148V86a74 74 0 0 1 148 0v62" fill="var(--nook-sky)"/>
      <circle cx="185" cy="60" r="25" fill="var(--color-spine-d)" opacity=".78"/>
      <path d="M104 88q31-26 65-15t47-4q17-7 34-1l2 18v55H104Z" fill="var(--color-spine-c)" opacity=".48"/>
      <path d="M104 80q28-7 72 11 37-25 76-15v67H104Z" fill="var(--color-sage)" opacity=".65"/>
      <path d="M104 87q37-12 103 20 27-19 45-20v53H104Z" fill="var(--color-forest)"/>
      <g stroke="var(--color-forest)" strokeWidth="1.6">
        <path d="M127 50q5-2 9 3 1-6 7-8m-2-10q6 0 8 4 2-5 7-6m52 20q5-2 8 2 1-4 6-6"/>
      </g>
      <path d="M199 64h33m-27-4h16m-87 2h45m-37-4h22" stroke="var(--cover-ink)" opacity=".78" strokeWidth="1.7"/>
      {/* Olive sprig */}
      <g fill="var(--color-sage)">
        <path d="M81 115Q85 57 39 39m44 63q0-40 16-55M80 94Q61 80 30 82" fill="none" stroke="var(--color-sage)" strokeWidth="2"/>
        <path d="M59 52Q37 53 26 31q24 1 33 21M71 65Q56 43 67 22q12 18 4 43M78 76Q63 60 35 64q17 18 43 12M87 72q-8-30 15-46-1 25-15 46"/>
        <path d="M56 85Q35 65 9 81q21 10 47 4M74 91Q56 84 38 99q23 6 36-8M84 88q3-21 26-31-5 21-26 31" opacity=".82"/>
      </g>
      {/* Table and earthenware vase */}
      <ellipse cx="182" cy="147" rx="152" ry="7" fill="var(--color-spine-c)" opacity=".22"/>
      <path d="M10 147h340M22 152h72m26 5h74m98-4h45" stroke="var(--color-spine-c)" opacity=".7"/>
      <path d="M64 100h31l-2 10q24 17 5 36H60q-17-20 7-36Z" fill="var(--color-spine-d)"/>
      <path d="M66 103h27m-37 23q23 4 46 0m-46 5q23 4 46 0" stroke="var(--cover-ink)" strokeWidth="2"/>
      <path d="M84 109q14 17 0 37h14q19-19-5-36l2-10H82Z" fill="var(--cover-2)" opacity=".25"/>
      {/* Three cloth-bound books with a ribbon marker */}
      <g strokeWidth="1.5">
        <path d="M241 121H101a13 13 0 0 0 0 26h140Z" fill="var(--cover-1)"/>
        <path d="M237 125H119q-9 9 0 18h118q-4-9 0-18" fill="var(--cover-ink)"/>
        <path d="M100 125q-6 9 0 18m5-18q-6 9 0 18" stroke="var(--color-on-forest-accent)"/>
        <path d="M127 130h101m-110 5h92m-56 4h79" stroke="var(--color-spine-c)" opacity=".45"/>
        <path d="M196 134h12v29l-6-6-6 6Z" fill="var(--color-spine-d)"/>
        <path d="M103 100h144a11 11 0 0 1 0 22H103Z" fill="var(--color-spine-d)"/>
        <path d="M109 104h123q7 7 0 14H109Z" fill="var(--cover-ink)"/>
        <path d="M111 109h111m-84 4h96" stroke="var(--color-spine-c)" opacity=".5"/>
        <path d="M240 104v14m5-14v14" stroke="var(--cover-ink)"/>
        <g transform="rotate(-4 227 99)">
          <rect x="92" y="78" width="138" height="22" rx="5" fill="var(--cover-2)"/>
          <path d="M101 81v16m5-16v16m109-16v16m5-16v16m-99-8h26m28 0h25m-45 0 6-5 6 5-6 5Z" stroke="var(--cover-ink)" opacity=".85"/>
        </g>
      </g>
      {/* Tea and curling steam */}
      <g stroke="var(--color-spine-c)" strokeWidth="2">
        <path d="M273 85c16-19-16-21 2-46m14 40c13-15-8-18 2-32" opacity=".7"/>
        <path d="M308 103q23-9 18 10-3 11-21 12" strokeWidth="7"/>
      </g>
      <path d="M247 98q-1 31 19 43h28q20-12 19-43Z" fill="var(--color-spine-c)"/>
      <path d="M249 98q0 29 17 42h19q17-13 17-42" fill="var(--color-spine-d)"/>
      <ellipse cx="280" cy="98" rx="33" ry="7" fill="var(--cover-ink)"/>
      <ellipse cx="280" cy="99" rx="29" ry="4" fill="var(--cover-5)"/>
      <path d="M235 139h90l-10 7h-70Z" fill="var(--cover-5)"/>
      <path d="M272 127q6-13 17-15-2 13-17 15Zm4-4q-9-1-9-10 8 1 9 10" fill="var(--cover-ink)"/>
    </svg>
  );
}

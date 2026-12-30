// Coach Knox, drawn for Knight School: a white horse in a coach's jacket. One drawing holds every expression;
// style.css shows the right eyes, brows and mouth for .coach[data-mood] and moves the mouth while .talking.
export const knox = () => `<svg class="knox-face" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
  <path class="k-mane" d="M80 16c14 6 21 20 20 36 5 12 4 26-2 38l-18 6z"/>
  <path class="k-jacket" d="M18 122c1-15 12-22 24-25h36c12 3 23 10 24 25z"/>
  <path d="M42 97l18 16 18-16-4-5H46z" fill="#fff"/>
  <path d="M46 96l14 15 14-15" fill="none" stroke="#22222c" stroke-width="2.4"/>
  <circle cx="60" cy="114" r="4.6" fill="#F7C045" stroke="#22222c" stroke-width="1.6"/>
  <g class="k-head">
    <g class="k-ears"><path d="M37 36C30 24 30 12 35 4c9 5 15 13 17 23z" fill="#F7F3EC" stroke="#22222c" stroke-width="2.4"/><path d="M39 29c-3-7-3-13-1-17 5 4 7 8 8 13z" fill="#F2B8A6"/>
      <path d="M83 36c7-12 7-24 2-32-9 5-15 13-17 23z" fill="#F7F3EC" stroke="#22222c" stroke-width="2.4"/><path d="M81 29c3-7 3-13 1-17-5 4-7 8-8 13z" fill="#F2B8A6"/></g>
    <path d="M34 44c0-16 11-25 26-25s26 9 26 25c0 13-5 19-4 31 1 17-8 27-22 27S37 92 38 75c1-12-4-18-4-31z" fill="#F7F3EC" stroke="#22222c" stroke-width="2.4"/>
    <path d="M38 78c2-10 11-13 22-13s20 3 22 13c1 15-8 23-22 23s-23-8-22-23z" fill="#EBD9C8"/>
    <path class="k-band" d="M35 35c14-6 36-6 50 0l1 9c-15-6-37-6-52 0z"/>
    <path class="k-mane" d="M61 6c-11 5-16 14-12 27 3-5 6-7 9-7 0 5 1 9 4 13 2-5 4-9 9-10 2-10-2-18-10-23z"/>
    <ellipse cx="51" cy="75" rx="2.6" ry="3.4" fill="#7A5C4C"/><ellipse cx="69" cy="75" rx="2.6" ry="3.4" fill="#7A5C4C"/>
    <g class="k-eyes"><g class="e-open"><ellipse cx="47" cy="54" rx="7.4" ry="8.6" fill="#fff" stroke="#22222c" stroke-width="2"/><ellipse cx="73" cy="54" rx="7.4" ry="8.6" fill="#fff" stroke="#22222c" stroke-width="2"/>
      <g class="k-pupils"><circle cx="48.5" cy="55" r="4.4" fill="#22222c"/><circle cx="71.5" cy="55" r="4.4" fill="#22222c"/><circle cx="50.2" cy="53" r="1.5" fill="#fff"/><circle cx="73.2" cy="53" r="1.5" fill="#fff"/></g></g>
      <path class="e-happy" d="M40 56q7-9 14 0M66 56q7-9 14 0" fill="none" stroke="#22222c" stroke-width="3.2" stroke-linecap="round"/></g>
    <g class="k-brows" fill="none" stroke="#22222c" stroke-width="3.4" stroke-linecap="round"><path class="b-l" d="M40 43q6-4 13-1"/><path class="b-r" d="M67 42q7-3 13 1"/></g>
    <g class="k-mouth"><path class="m-smile" d="M49 86q11 9 22 0" fill="none" stroke="#22222c" stroke-width="2.8" stroke-linecap="round"/>
      <path class="m-grin" d="M46 83h28c0 9-6 14-14 14s-14-5-14-14z" fill="#8E2F3C" stroke="#22222c" stroke-width="2.2" stroke-linejoin="round"/><path class="m-grin" d="M48 84.5h24v3.5H48z" fill="#fff"/>
      <path class="m-frown" d="M50 92q10-9 20 0" fill="none" stroke="#22222c" stroke-width="2.8" stroke-linecap="round"/>
      <ellipse class="m-wow" cx="60" cy="89" rx="7" ry="8.5" fill="#8E2F3C" stroke="#22222c" stroke-width="2.2"/>
      <path class="m-hmm" d="M52 90l15-3" fill="none" stroke="#22222c" stroke-width="2.8" stroke-linecap="round"/>
      <g class="m-talk"><ellipse cx="60" cy="88" rx="10" ry="7" fill="#8E2F3C" stroke="#22222c" stroke-width="2.2"/><ellipse cx="60" cy="92" rx="5.5" ry="2.4" fill="#E98A8F"/></g></g>
  </g></svg>`;

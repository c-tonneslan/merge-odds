/**
 * Shadow-DOM styles. Colors come from GitHub's Primer CSS variables, which
 * inherit through the shadow boundary, so the UI follows whatever theme the
 * user picked on GitHub (light, dark, dimmed, high contrast). The literal
 * fallbacks only apply if GitHub ever stops shipping those variables.
 */
export const STYLES = /* css */ `
:host {
  all: initial;
  display: block;
  --mo-fg: var(--fgColor-default, var(--color-fg-default, #1f2328));
  --mo-fg-muted: var(--fgColor-muted, var(--color-fg-muted, #59636e));
  --mo-accent: var(--fgColor-accent, var(--color-accent-fg, #0969da));
  --mo-success: var(--fgColor-success, var(--color-success-fg, #1a7f37));
  --mo-attention: var(--fgColor-attention, var(--color-attention-fg, #9a6700));
  --mo-danger: var(--fgColor-danger, var(--color-danger-fg, #d1242f));
  --mo-severe: var(--fgColor-severe, var(--color-severe-fg, #bc4c00));
  --mo-done: var(--fgColor-done, var(--color-done-fg, #8250df));
  --mo-bg: var(--bgColor-default, var(--color-canvas-default, #ffffff));
  --mo-bg-muted: var(--bgColor-muted, var(--color-canvas-subtle, #f6f8fa));
  --mo-bg-neutral: var(--bgColor-neutral-muted, var(--color-neutral-muted, rgba(129, 139, 152, 0.12)));
  --mo-bg-success: var(--bgColor-success-muted, var(--color-success-subtle, #dafbe1));
  --mo-bg-attention: var(--bgColor-attention-muted, var(--color-attention-subtle, #fff8c5));
  --mo-bg-danger: var(--bgColor-danger-muted, var(--color-danger-subtle, #ffebe9));
  --mo-bg-severe: var(--bgColor-severe-muted, var(--color-severe-subtle, #fff1e5));
  --mo-bg-accent: var(--bgColor-accent-muted, var(--color-accent-subtle, #ddf4ff));
  --mo-bg-done: var(--bgColor-done-muted, var(--color-done-subtle, #fbefff));
  --mo-border: var(--borderColor-default, var(--color-border-default, #d1d9e0));
  --mo-border-muted: var(--borderColor-muted, var(--color-border-muted, #d1d9e0b3));
  --mo-border-attention: var(--borderColor-attention-muted, var(--color-attention-muted, rgba(212, 167, 44, 0.4)));
  --mo-border-success: var(--borderColor-success-muted, var(--color-success-muted, rgba(74, 194, 107, 0.4)));
  --mo-border-accent: var(--borderColor-accent-muted, var(--color-accent-muted, rgba(84, 174, 255, 0.4)));
  --mo-shadow: var(--shadow-floating-large, 0 0 0 1px #d1d9e0, 0 40px 80px 0 rgba(37, 41, 46, 0.24));
  --mo-radius: var(--borderRadius-medium, 6px);
  --mo-mono: var(--fontStack-monospace, ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace);
  font-family: var(--fontStack-sansSerif, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif);
  font-size: 14px;
  line-height: 1.5;
  color: var(--mo-fg);
}
:host([data-mode='dark']) {
  --mo-fg: var(--fgColor-default, #f0f6fc);
  --mo-fg-muted: var(--fgColor-muted, #9198a1);
  --mo-accent: var(--fgColor-accent, #4493f8);
  --mo-success: var(--fgColor-success, #3fb950);
  --mo-attention: var(--fgColor-attention, #d29922);
  --mo-danger: var(--fgColor-danger, #f85149);
  --mo-severe: var(--fgColor-severe, #db6d28);
  --mo-done: var(--fgColor-done, #ab7df8);
  --mo-bg: var(--bgColor-default, #0d1117);
  --mo-bg-muted: var(--bgColor-muted, #151b23);
  --mo-bg-neutral: var(--bgColor-neutral-muted, rgba(101, 108, 118, 0.2));
  --mo-bg-success: var(--bgColor-success-muted, rgba(46, 160, 67, 0.15));
  --mo-bg-attention: var(--bgColor-attention-muted, rgba(187, 128, 9, 0.15));
  --mo-bg-danger: var(--bgColor-danger-muted, rgba(248, 81, 73, 0.1));
  --mo-bg-severe: var(--bgColor-severe-muted, rgba(219, 109, 40, 0.1));
  --mo-bg-accent: var(--bgColor-accent-muted, rgba(56, 139, 253, 0.1));
  --mo-bg-done: var(--bgColor-done-muted, rgba(171, 125, 248, 0.15));
  --mo-border: var(--borderColor-default, #3d444d);
  --mo-border-muted: var(--borderColor-muted, #3d444db3);
  --mo-shadow: var(--shadow-floating-large, 0 0 0 1px #3d444d, 0 24px 48px 0 #010409);
}

*, *::before, *::after { box-sizing: border-box; }
a { color: var(--mo-accent); text-decoration: none; }
a:hover { text-decoration: underline; }
button { font: inherit; color: inherit; }
.octicon { fill: currentColor; vertical-align: text-bottom; flex: none; }
.muted { color: var(--mo-fg-muted); }
.mono { font-family: var(--mo-mono); font-size: 12px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* ---------- repo panel ---------- */
.panel { display: flex; flex-direction: column; gap: 12px; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.5; color: var(--mo-fg); display: flex; align-items: center; gap: 6px; }
.summary { margin: -4px 0 0; color: var(--mo-fg-muted); font-size: 12px; }

.label {
  display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;
  padding: 0 8px; font-size: 12px; font-weight: 500; line-height: 20px;
  border: 1px solid transparent; border-radius: 2em;
}
.label.good { color: var(--mo-success); background: var(--mo-bg-success); border-color: var(--mo-border-success); }
.label.fair { color: var(--mo-attention); background: var(--mo-bg-attention); border-color: var(--mo-border-attention); }
.label.long-shot { color: var(--mo-danger); background: var(--mo-bg-danger); border-color: var(--mo-danger); }
.label.dormant { color: var(--mo-severe); background: var(--mo-bg-severe); border-color: var(--mo-severe); }
.label.insufficient, .label.neutral { color: var(--mo-fg-muted); background: var(--mo-bg-neutral); border-color: var(--mo-border); }

.rates { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.rate { border: 1px solid var(--mo-border-muted); border-radius: var(--mo-radius); padding: 8px 10px; background: var(--mo-bg-muted); min-width: 0; }
.rate.primary { background: var(--mo-bg); border-color: var(--mo-border); }
.rate-label { font-size: 12px; color: var(--mo-fg-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rate-value { font-size: 24px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; }
.rate-sub { font-size: 12px; color: var(--mo-fg-muted); font-variant-numeric: tabular-nums; }
.bar { height: 6px; margin: 6px 0 4px; border-radius: 3px; background: var(--mo-bg-neutral); overflow: hidden; }
.bar > span { display: block; height: 100%; border-radius: 3px; background: var(--mo-done); }
.rate:not(.primary) .bar > span { opacity: 0.55; }

.facts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.fact { display: flex; gap: 8px; align-items: flex-start; color: var(--mo-fg); }
.fact > .octicon { color: var(--mo-fg-muted); margin-top: 2px; }
.fact-body { min-width: 0; flex: 1; }
.fact strong { font-weight: 600; font-variant-numeric: tabular-nums; }
.tag {
  display: inline-block; margin-left: 4px; padding: 0 6px; font-size: 11px; font-weight: 500; line-height: 18px;
  border-radius: 2em; color: var(--mo-severe); background: var(--mo-bg-severe); vertical-align: 1px;
}

.policy { border-left: 2px solid var(--mo-done); padding: 0 0 0 8px; margin-top: 4px; font-size: 12px; color: var(--mo-fg-muted); overflow-wrap: anywhere; }
.policy strong { color: var(--mo-fg); font-weight: 600; }
.policy q { quotes: '\\201C' '\\201D'; }

/* ---------- open for newcomers ---------- */
.nc { display: flex; flex-direction: column; gap: 6px; padding-top: 12px; border-top: 1px solid var(--mo-border-muted); }
.nc-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.nc-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.5; color: var(--mo-fg); display: inline-flex; align-items: center; gap: 6px; }
.counter {
  display: inline-block; min-width: 20px; padding: 0 6px; font-size: 12px; font-weight: 500; line-height: 18px; text-align: center;
  border-radius: 2em; background: var(--mo-bg-neutral); color: var(--mo-fg); font-variant-numeric: tabular-nums;
}
.nc-all { font-size: 12px; white-space: nowrap; }
.nc-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.nc-row { display: flex; gap: 8px; align-items: flex-start; min-width: 0; }
.nc-row > .octicon { margin-top: 2px; }
.octicon.open { color: var(--mo-success); }
.nc-body { min-width: 0; flex: 1; }
.nc-link { display: block; font-weight: 600; color: var(--mo-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nc-link:hover { color: var(--mo-accent); }
.nc-meta { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 12px; color: var(--mo-fg-muted); line-height: 18px; white-space: nowrap; }
.nc-meta > * { flex: none; }
.nc-meta > .nc-label { flex: 0 1 auto; min-width: 0; }
.nc-more { margin-left: -4px; }
.nc-comments { display: inline-flex; align-items: center; gap: 3px; font-variant-numeric: tabular-nums; }
.nc-comments .octicon { width: 12px; height: 12px; vertical-align: middle; }
.nc-label {
  display: inline-flex; align-items: center; gap: 4px; padding: 0 7px;
  font-size: 11px; font-weight: 500; line-height: 16px; color: var(--mo-fg-muted);
  border: 1px solid var(--mo-border); border-radius: 2em; overflow: hidden;
}
.nc-label-text { overflow: hidden; text-overflow: ellipsis; }
.nc-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.35); }
.nc-divider { margin-top: 2px; padding-top: 6px; border-top: 1px dashed var(--mo-border-muted); font-size: 12px; font-weight: 500; color: var(--mo-attention); }
.nc-note { margin: 2px 0 0; display: flex; gap: 6px; align-items: flex-start; font-size: 12px; color: var(--mo-fg-muted); }
.nc-note > .octicon { width: 12px; height: 12px; margin-top: 3px; }
.nc-note > .octicon.ok { color: var(--mo-success); }

.head-end { display: inline-flex; align-items: center; gap: 4px; }
.foot { font-size: 12px; color: var(--mo-fg-muted); display: flex; flex-direction: column; gap: 2px; }
.foot > div { display: flex; flex-wrap: wrap; gap: 0 6px; align-items: baseline; }
.foot .sep::before { content: '·'; }
.linkish { background: none; border: 0; padding: 0; color: var(--mo-accent); cursor: pointer; font-size: inherit; }
.linkish:hover { text-decoration: underline; }
.linkish:disabled { color: var(--mo-fg-muted); cursor: default; text-decoration: none; }

.notice { border: 1px solid var(--mo-border-attention); background: var(--mo-bg-attention); border-radius: var(--mo-radius); padding: 8px 10px; font-size: 12px; display: flex; gap: 8px; }
.notice .octicon { color: var(--mo-attention); margin-top: 1px; }

.skeleton { height: 12px; border-radius: 6px; background: var(--mo-bg-neutral); animation: pulse 1.2s ease-in-out infinite; }
.skeleton.big { height: 54px; }
@keyframes pulse { 50% { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }

/* sidebar placement: mirror GitHub's section spacing */
:host([data-placement='sidebar'][data-separator]) .panel { padding: 16px 0; border-top: 1px solid var(--mo-border-muted); }

/* ---------- floating card ---------- */
.float { position: fixed; right: 16px; bottom: 16px; z-index: 29; max-width: calc(100vw - 32px); }
.float-card { width: 320px; max-width: 100%; max-height: calc(100vh - 96px); overflow: auto; background: var(--mo-bg); border-radius: 12px; box-shadow: var(--mo-shadow); padding: 16px; }
.pill {
  display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; cursor: pointer;
  border: 1px solid var(--mo-border); border-radius: 2em; background: var(--mo-bg); color: var(--mo-fg);
  box-shadow: var(--shadow-resting-medium, 0 1px 1px 0 rgba(31, 35, 40, 0.04), 0 3px 6px 0 rgba(31, 35, 40, 0.12));
  font-size: 12px; font-weight: 600;
}
.pill:hover { background: var(--mo-bg-muted); }
.pill .label { font-weight: 500; }
.icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: var(--mo-radius); background: transparent; color: var(--mo-fg-muted); cursor: pointer; }
.icon-btn:hover { background: var(--mo-bg-neutral); color: var(--mo-fg); }
:is(a, button):focus-visible { outline: 2px solid var(--mo-accent); outline-offset: 1px; border-radius: 3px; }

/* ---------- issue banner ---------- */
.banner { margin: 16px 0; border: 1px solid var(--mo-border); border-radius: var(--mo-radius); background: var(--mo-bg); overflow: hidden; }
.banner-head { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; }
.banner.warn .banner-head { background: var(--mo-bg-attention); }
.banner.warn { border-color: var(--mo-border-attention); }
.banner.ok .banner-head { background: var(--mo-bg-muted); }
.banner-head > .octicon { margin-top: 2px; }
.banner.warn .banner-head > .octicon { color: var(--mo-attention); }
.banner.ok .banner-head > .octicon { color: var(--mo-success); }
.banner-title { font-weight: 600; }
.banner-text { flex: 1; min-width: 0; }
.banner-brand { font-size: 12px; color: var(--mo-fg-muted); white-space: nowrap; display: flex; align-items: center; gap: 6px; }
.prs { list-style: none; margin: 0; padding: 4px 0; border-top: 1px solid var(--mo-border-muted); }
.pr { display: flex; align-items: center; gap: 8px; padding: 4px 12px; min-width: 0; }
.pr .octicon.open { color: var(--mo-success); }
.pr .octicon.draft { color: var(--mo-fg-muted); }
.pr a { font-weight: 600; color: var(--mo-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.pr a:hover { color: var(--mo-accent); }
.pr .meta { font-size: 12px; color: var(--mo-fg-muted); white-space: nowrap; }
.banner-foot { padding: 6px 12px 8px; font-size: 12px; color: var(--mo-fg-muted); border-top: 1px solid var(--mo-border-muted); }
.banner-foot a { color: var(--mo-fg-muted); text-decoration: underline; text-decoration-color: var(--mo-border); }
.banner-foot a:hover { color: var(--mo-accent); }
`;

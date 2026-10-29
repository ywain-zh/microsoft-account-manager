import { h } from 'vue';

/**
 * 项目通用的复制图标，与 AccountsView.vue / CloudMailAccountsView.vue 中现有的内联定义保持一致。
 * 配合全局样式类 `table-icon-button`（src/style.css）使用。
 */
export const CopyGlyph = () =>
  h(
    'svg',
    { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' },
    [
      h('path', {
        d: 'M7 7.75A1.75 1.75 0 0 1 8.75 6h6.5A1.75 1.75 0 0 1 17 7.75v6.5A1.75 1.75 0 0 1 15.25 16h-6.5A1.75 1.75 0 0 1 7 14.25z',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linejoin': 'round'
      }),
      h('path', {
        d: 'M4.75 13.25A1.75 1.75 0 0 1 3 11.5V5.25A1.75 1.75 0 0 1 4.75 3.5H11A1.75 1.75 0 0 1 12.75 5.25',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linecap': 'round'
      })
    ]
  );

/** 订阅链接图标，用于表格里的「复制链接」按钮。 */
export const LinkGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('path', {
      d: 'M8.4 11.6a3.4 3.4 0 0 0 4.8 0l2.2-2.2a3.4 3.4 0 1 0-4.8-4.8l-1.1 1.1',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round'
    }),
    h('path', {
      d: 'M11.6 8.4a3.4 3.4 0 0 0-4.8 0l-2.2 2.2a3.4 3.4 0 1 0 4.8 4.8l1.1-1.1',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round'
    })
  ]);

/** 公告图标，用于表格里的轻量公告入口。 */
export const MegaphoneGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('path', {
      d: 'M4 8.25v3.5a1 1 0 0 0 1 1h1.75l6.5 3V4.25l-6.5 3H5a1 1 0 0 0-1 1Z',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linejoin': 'round'
    }),
    h('path', {
      d: 'M6.9 12.9v2.85',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round'
    })
  ]);

/** 调度设置标题图标。 */
export const SlidersGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('path', { d: 'M3.25 6.25h13.5M3.25 13.75h13.5', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
    h('circle', { cx: '7.5', cy: '6.25', r: '1.75', stroke: 'currentColor', 'stroke-width': '1.5' }),
    h('circle', { cx: '12.75', cy: '13.75', r: '1.75', stroke: 'currentColor', 'stroke-width': '1.5' })
  ]);

/** 信息提示图标。 */
export const InfoGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('circle', { cx: '10', cy: '10', r: '7', stroke: 'currentColor', 'stroke-width': '1.5' }),
    h('path', { d: 'M10 9v4.25', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
    h('circle', { cx: '10', cy: '6.6', r: '0.9', fill: 'currentColor' })
  ]);

/** 时间计划图标。 */
export const ClockGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('circle', { cx: '10', cy: '10', r: '7', stroke: 'currentColor', 'stroke-width': '1.5' }),
    h('path', { d: 'M10 6.25V10l2.6 1.6', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  ]);

/** 重试策略图标。 */
export const RetryGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('path', {
      d: 'M4.5 10a5.5 5.5 0 0 1 9.4-3.9M15.5 10a5.5 5.5 0 0 1-9.4 3.9',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round'
    }),
    h('path', { d: 'M13.9 3.6v2.5h-2.5M6.1 16.4v-2.5h2.5', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  ]);

/** 系统设置图标。 */
export const GearGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('circle', { cx: '10', cy: '10', r: '2.4', stroke: 'currentColor', 'stroke-width': '1.5' }),
    h('path', {
      d: 'M10 3.2v1.6M10 15.2v1.6M16.8 10h-1.6M4.8 10H3.2M14.8 5.2l-1.13 1.13M6.33 13.67 5.2 14.8M14.8 14.8l-1.13-1.13M6.33 6.33 5.2 5.2',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round'
    })
  ]);

/** 新增账号图标。 */
export const UserPlusGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('circle', { cx: '8.5', cy: '7', r: '2.75', stroke: 'currentColor', 'stroke-width': '1.5' }),
    h('path', { d: 'M3.75 16.25a4.75 4.75 0 0 1 9.5 0', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
    h('path', { d: 'M15.5 6.5v4M13.5 8.5h4', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' })
  ]);

/** 日志列表图标。 */
export const ListGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('path', { d: 'M5 5.5h11M5 10h11M5 14.5h11', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
    h('circle', { cx: '2.9', cy: '5.5', r: '0.85', fill: 'currentColor' }),
    h('circle', { cx: '2.9', cy: '10', r: '0.85', fill: 'currentColor' }),
    h('circle', { cx: '2.9', cy: '14.5', r: '0.85', fill: 'currentColor' })
  ]);

/** 凭据/密钥图标。 */
export const KeyGlyph = () =>
  h('svg', { viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' }, [
    h('circle', { cx: '7.25', cy: '12.75', r: '3', stroke: 'currentColor', 'stroke-width': '1.5' }),
    h('path', { d: 'M9.6 10.4 15.4 4.6M13.1 6.9l1.7 1.7M14.9 5.1l1.7 1.7', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  ]);

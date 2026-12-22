import $ from 'jquery';
// MathQuill's build looks for a global jQuery.
(window as unknown as Record<string, unknown>).jQuery = $;

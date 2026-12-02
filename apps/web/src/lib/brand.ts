/**
 * The name shown on the ERP's sign-in pages and in the browser tab, and the one school this
 * install serves (if any). Both come from the build environment.
 */
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'School ERP';

/** Set for a single-school install: the school address (slug) registering is limited to. */
export const SCHOOL_SLUG = process.env.NEXT_PUBLIC_SCHOOL_SLUG || '';

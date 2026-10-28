// Which app this build is: eria-ui-app (house pages, and their management by
// level 0) or eria-ui-admin (administration, level 0 only), from `--mode admin`.
export const ADMIN = import.meta.env.MODE === 'admin';

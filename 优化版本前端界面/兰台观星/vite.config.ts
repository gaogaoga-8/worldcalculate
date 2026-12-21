import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { lantaiPlugin } from "../../server/lantai";
import { oraclePlugin } from "../../server/oraclePlugin";

const root = path.dirname(fileURLToPath(import.meta.url));
const worldcal = path.resolve(root, "../..");

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, worldcal, "");
  for (const key of ["ORACLE_API_KEY", "ORACLE_BASE_URL", "ORACLE_MODEL", "CURSOR_API_KEY"]) {
    if (env[key]) process.env[key] = env[key];
  }
  process.env.LANTAI_DB ||= path.join(worldcal, ".data", "lantai.sqlite");
  const skipSpirit = process.env.VITE_SKIP_SPIRIT === "1";
  return {
    base: "./",
    plugins: [oraclePlugin(), lantaiPlugin()],
    server: {
      host: "127.0.0.1",
      port: 5182,
      strictPort: true,
      fs: { allow: [root, worldcal] },
    },
    preview: { host: "127.0.0.1", port: 5183 },
    build: {
      target: "es2022",
      rollupOptions: {
        input: {
          main: "index.html",
          birth: "birth.html",
          xingxi: "xingxi.html",
          ...(skipSpirit ? {} : { spirit: "spirit-preview.html" }),
        },
      },
    },
  };
});

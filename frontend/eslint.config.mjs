import {defineConfig,globalIgnores} from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
export default defineConfig([...next,globalIgnores([".next/**","public/editor-assets/**","next-env.d.ts"])]);

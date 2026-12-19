import "dotenv/config"

import { defineConfig, env } from "prisma/config"

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // `server-only` (imported by the db client) needs the react-server condition outside Next.js.
    seed: "node --conditions=react-server --import tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
})

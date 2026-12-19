import "dotenv/config"

import { db } from "@/src/server/db"
import { seedPermissions } from "@/src/server/authz/seed"

// Safe to run any number of times: see seedPermissions.
async function main() {
  const result = await seedPermissions(db)
  console.log(`Seeded ${result.permissions} permissions and ${result.mappings} role mappings.`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())

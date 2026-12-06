import mongoose from "mongoose";
import { devEmails, hashPassword } from "./auth.js";
import { connectDatabase, User } from "./models.js";
import { production } from "./config.js";

try {
  if (production)
    throw new Error("Development accounts can only be seeded locally.");
  await connectDatabase();
  const accounts = [
    {
      name: "Admin",
      email: devEmails[0],
      role: "admin",
      password: "Admin@123",
    },
    {
      name: "Student",
      email: devEmails[1],
      role: "student",
      password: "Student@123",
    },
  ];
  for (const { email, password, ...profile } of accounts) {
    const record = await User.findOneAndUpdate(
      { email },
      {
        $setOnInsert: {
          ...profile,
          email,
          developmentOnly: true,
          passwordHash: await hashPassword(password),
        },
      },
      { upsert: true, new: true, runValidators: true },
    ).select("+developmentOnly");
    if (!record.developmentOnly)
      throw new Error(
        "A reserved email belongs to an existing account: " + email,
      );
  }
  console.log("Development accounts are ready.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Seed failed.");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

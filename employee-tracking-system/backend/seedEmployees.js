const path = require('path')
const dotenv = require('dotenv')
const bcrypt = require('bcryptjs')
const mongoose = require('mongoose')
const User = require('./models/User')

dotenv.config({ path: path.join(__dirname, '.env') })

const employees = [
  { name: 'Kasun Perera', email: 'kasun@company.com' },
  { name: 'Nimali Silva', email: 'nimali@company.com' },
  { name: 'Nuwan Fernando', email: 'nuwan@company.com' },
  { name: 'Dilani Jayawardena', email: 'dilani@company.com' },
  { name: 'Chaminda Bandara', email: 'chaminda@company.com' }
]

const seedEmployees = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is required')
  }

  if (!process.env.EMPLOYEE_SEED_PASSWORD) {
    throw new Error('EMPLOYEE_SEED_PASSWORD is required')
  }

  await mongoose.connect(process.env.MONGO_URI)

  try {
    for (const employee of employees) {
      const email = employee.email.toLowerCase()

      if (await User.exists({ email })) {
        console.log(`Skipped existing employee: ${email}`)
        continue
      }

      const hashedPassword = await bcrypt.hash(process.env.EMPLOYEE_SEED_PASSWORD, 12)

      try {
        await User.create({
          name: employee.name,
          email,
          password: hashedPassword,
          role: 'employee'
        })
        console.log(`Created employee: ${email}`)
      } catch (error) {
        if (error.code === 11000) {
          console.log(`Skipped existing employee: ${email}`)
          continue
        }

        throw error
      }
    }
  } finally {
    await mongoose.disconnect()
  }
}

seedEmployees().catch(error => {
  console.error('Employee seeding failed:', error.message)
  process.exitCode = 1
})

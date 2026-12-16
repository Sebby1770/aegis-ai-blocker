import { config } from 'zod'

// Run before importing any schemas. The standalone page permits only its
// hashed script, so even a caught probe for dynamic compilation is unwanted.
config({ jitless: true })

// Convex trusts the passes that Clerk signs for this game. Each deployment names its own Clerk address.
export default { providers: [{ domain: process.env.CLERK_JWT_ISSUER_DOMAIN, applicationID: 'convex' }] };

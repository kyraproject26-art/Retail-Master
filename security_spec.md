# Retail Master — Security Specification (`security_spec.md`)

## 1. Data Invariants
1. Every store document `/stores/{storeId}` MUST have `ownerId == request.auth.uid` (verified Google user) or be accessed by the bootstrapped admin (`kyraproject26@gmail.com` with `email_verified == true`) or a document in `/admins/{uid}`.
2. Every subcollection document (`products`, `transactions`, `customers`, `kasbonPayments`, `restocks`, `opnames`, `cashEntries`, `shifts`) MUST belong to an existing parent store `/stores/{storeId}` whose `ownerId == request.auth.uid` (Master Gate), and carry immutable `ownerId == request.auth.uid`.
3. PII (`customers.phone`, `customers.address`, `ownerEmail`) is strictly isolated to `isOwner(storeId) || isAdmin()`. No blanket `isSignedIn()` reads or lists.
4. All document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` characters.
5. Every string field is bounded by `.size() <= MAX` matching `firebase-blueprint.json`.
6. Every array field (`tiers <= 10`, `transaction.items <= 100`, `opname.items <= 200`) is bounded.
7. Temporal integrity: `createdAt == request.time` on create; `updatedAt == request.time` on create and update; `createdAt` and `ownerId` are immutable on update.
8. Closed shifts (`status == 'closed'`) are terminally locked except for `isAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated read** of `/stores/uid_victim/customers/cst_1`.
2. **Cross-tenant read** of `/stores/uid_victim/products/prd_1` by authenticated attacker `uid_attacker`.
3. **Owner spoofing on create**: `/stores/uid_attacker/products/prd_1` with `{ ownerId: "uid_victim" }`.
4. **Shadow field injection** on create: `/stores/uid_attacker/products/prd_1` with extra field `isAdmin: true`.
5. **Email spoofing**: token with `email: "kyraproject26@gmail.com"` and `email_verified: false` reading `/stores/uid_victim`.
6. **ID poisoning**: creating `/stores/uid_attacker/products/<1500 char id>`.
7. **Value poisoning on update**: updating `product.name` to a boolean or 500-char string.
8. **Immutable field mutation**: updating `transaction.ownerId` or `transaction.createdAt`.
9. **Client-forged timestamp**: creating a product with `createdAt: Timestamp(2020-01-01)`.
10. **Unbounded array DoS**: creating a transaction with 250 items in `items`.
11. **Terminal state bypass**: non-admin updating a `shift` whose existing `status == 'closed'`.
12. **Blanket list scraping**: calling `list` on `/stores/uid_victim/customers` from `uid_attacker`.

# CLP Sales & Incentive app

A web app that shows customer sales and CLP incentive for the year, locked by level:

| Role  | Who                      | Sees                                   |
|-------|--------------------------|----------------------------------------|
| ADMIN | Head office              | Everything, plus the Admin page        |
| ZONE  | Zone head                | Their zone, by region, district, group |
| ZSM   | Regional head            | Their region, by district and group    |
| FM    | FM, SSDO In Charge       | Their sales district, by group         |
| SDO   | SDO, SSDO                | Their sales group                      |

People sign in with their **mobile number and a 6-digit PIN**. The lock is enforced by
the database itself (row level security), so nobody can see another area's customers,
even by changing the link or calling the API directly.

Incentive follows the policy effective 1 January 2026 (yearly, on net value sale; the
higher slab rate applies to the whole amount). Admins can change the slabs on the Admin page.

| Category | File column        | Slab 1             | Slab 2             |
|----------|--------------------|--------------------|--------------------|
| A        | Basket 1           | ≥ Tk 25,000: 3.0%  | ≥ Tk 40,000: 3.5%  |
| B        | Basket 2           | ≥ Tk 40,000: 2.5%  | ≥ Tk 60,000: 3.0%  |
| C        | Other Than Basket  | ≥ Tk 60,000: 2.0%  | ≥ Tk 80,000: 2.5%  |

Customers with A+B+C ≥ Tk 8,00,000 are marked gift eligible (gift up to Tk 12,000).

---

## One-time setup (about 20 minutes)

### 1. Database and logins: Supabase
1. Create a free account at <https://supabase.com> and a **New project** (region: Singapore).
   Save the database password somewhere safe; the app does not need it.
2. Open **SQL Editor**, paste the whole of [`supabase/schema.sql`](supabase/schema.sql), and press **Run**.
3. In the SQL Editor, create yourself as the first admin (use your own number and a 6-digit PIN):
   ```sql
   select public.bootstrap_admin('01XXXXXXXXX', 'Your Name', '123456');
   ```
   You will be asked to change this PIN the first time you sign in.
4. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up".
   (Accounts are only created from the Admin page.) Keep the Email provider enabled; the app
   uses it behind the scenes with addresses like `8801XXXXXXXXX@phone.clp-app.local`, and no
   email is ever sent.
5. **Project Settings → API** (or **Data API**): copy the **Project URL** and the **anon / publishable key**.
   Both are safe to put in a web page; the locking does not depend on keeping them secret.
   Never copy the `service_role` / secret key anywhere.

### 2. Website: Netlify (free)
1. Sign in at <https://app.netlify.com> with GitHub, then **Add new site → Import an existing project**
   and choose this repository. The build settings are read from `netlify.toml`.
2. Before deploying, add two **environment variables**:
   - `VITE_SUPABASE_URL` = the Project URL
   - `VITE_SUPABASE_ANON_KEY` = the anon / publishable key
3. Deploy. You can rename the site (for example `clp-sales.netlify.app`) under **Site configuration**.

### 3. First sign in
Open the site, sign in with your number and PIN, choose your own PIN, then open **Admin**.

---

## Every month

On **Admin → Monthly data**, upload two files, both covering 1 January to the latest month:

1. **Sales file**: the `CLP Final File` (one sheet per region) *or* the raw line-level file
   (`Sales Zone, Sales Region, Sales District, Sales Group, Customer ID, Customer Name, Brand,
   Net Sales Amount, Basket`). The smaller CLP Final File is faster.
2. **Month-wise group file**: `Cal. Year / Month, Customer ID, Customer Name, Sales Group,
   Sales District, Sales Region`, one row per customer per month.

Each customer is shown under the sales group of their **latest month**. If a customer moved
groups, all of the year's sales still count toward their slab. Click **Check files**, review
the totals, then **Publish to all users**. The new upload replaces the old one.

## People and PINs

On **Admin → Users & PINs**, upload an Excel list with columns:

`Name | Mobile | Role | Designation | Zone | Region | Sales District | Sales Group`

Fill the area column that matches the role (SDO → Sales Group, FM → Sales District,
ZSM → Region, ZONE → Zone). Role is the access level; Designation (FM, SSDO In Charge, SSDO,
SDO…) is only shown on screen. Several areas can be separated with commas. Area names must
match the sales data exactly; the upload stops and lists any that do not.

New people get a random PIN, shown once, with a **WhatsApp** button that opens a ready-made
message to them. Everyone must choose their own PIN at first sign in. Use **Reset PIN** when
someone forgets theirs, and **Deactivate** when someone leaves.

## Notes
- A free Supabase project pauses after a week with no visits; open it from the Supabase
  dashboard to resume. Upgrade to the Pro plan if the app becomes daily-critical.
- Supabase limits repeated sign-in attempts, which protects the 6-digit PINs from guessing.

## Development
```bash
npm install
cp .env.example .env.local   # fill in the two values
npm run dev                   # local app
npm test                      # unit tests; set SALES_FILE and MONTH_FILE to also check real files
```

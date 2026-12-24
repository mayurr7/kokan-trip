# Setup

You need about 20 minutes, a computer and free accounts on Supabase and Cloudflare. **Do not add a card anywhere.** Without a card you cannot be charged.

## 1. Create the database (Supabase)

1. Go to <https://supabase.com> and sign up with GitHub.
2. Click **New project**. Choose the **Free** plan.
3. Name: `kokan-trip`. Region: **South Asia (Mumbai)**. Click **Generate a password** and save the password somewhere private.
4. Set these three options:
   - **Enable Data API**: ON
   - **Grant API access to new tables automatically**: OFF
   - **Enable RLS on new tables automatically**: ON
5. Click **Create new project** and wait until it is ready.

## 2. Allow phones to connect

1. In Supabase open **Authentication > Sign In / Providers**.
2. Turn on **Allow anonymous sign-ins** and click **Save**.

"Anonymous" only means no email is needed. Nobody can see the trip without the trip code and a PIN.

## 3. Create the tables

1. Open the file `supabase/schema.sql` on your computer and copy everything in it.
2. In Supabase open **SQL Editor**, start a new query, paste, and click **Run**.
3. If it warns about "destructive operations", that is expected. Click **Run** again. The file does not delete trip data.
4. You should see `Kokan Trip database is ready.`

## 4. Set the trip code

1. Think of a code with at least 8 letters and numbers that nobody can guess. Do not use `kokan2027`. Capital letters and spaces do not matter.
2. In **SQL Editor**, start a new query, put your code between the quotes, and click **Run**:

```sql
select private.set_trip_code('PUT-YOUR-CODE-HERE');
```

3. You should see `Trip code saved.` Then delete this query from the list on the left, so the code is not left there.

Never put the trip code in GitHub. Run this again any time to change the code. People who already joined stay joined.

## 5. Try it on your computer

1. In PowerShell, go to the project folder:

```powershell
cd C:\mayur\trip
```

2. Make your settings file:

```powershell
Copy-Item .env.example .env.local
```

3. Open it:

```powershell
notepad .env.local
```

4. In Supabase open **Project Settings > API Keys** and copy the **publishable** key (it starts with `sb_publishable_`). The **Project URL** is under **Project Settings > Data API**, or behind the **Connect** button at the top. It looks like `https://abcd.supabase.co`.
5. Fill in both lines, with no spaces or quotes, and save:

```
VITE_SUPABASE_URL=https://abcd.supabase.co
VITE_SUPABASE_KEY=sb_publishable_...
```

6. Start the app:

```powershell
npm install
```

```powershell
npm run dev
```

7. Open the address it prints. **Join as Mayur now** with your trip code and choose a PIN.

> **Never use the `secret` or `service_role` key.** It opens everything to anyone. If you ever paste it somewhere by mistake, delete it in Supabase and make a new one.

## 6. Put it online (Cloudflare Pages)

The code must already be on GitHub, in the `kokan-trip` repository. `.env.local` stays on your computer; Git ignores it.

1. Sign up at <https://dash.cloudflare.com>.
2. Open **Workers & Pages > Create**, choose **Pages**, then **Connect to Git**.
3. When GitHub asks, choose **Only select repositories** and pick only `kokan-trip`.
4. Use these settings:
   - Production branch: `main`
   - Build command: `npm run build`
   - Build output directory: `dist`
5. Under **Environment variables** add the same two names and values as in `.env.local`: `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`.
6. Click **Save and Deploy**. You get a link such as `https://kokan-trip.pages.dev`.

If you change a variable later, deploy again, or the site keeps the old value.

## 7. Share it

1. **Mayur must join first.** The first person to pick a name sets its PIN, and Mayur is the admin. If you did step 5, this is already done.
2. Open the link on your phone and join with the same PIN.
3. Send friends the link and the trip code in a private chat. Ask each one to pick only their own name and to join soon.
4. If someone picked the wrong name, reset that name's PIN in the app.

## Good to know

- **Forgotten PIN (a friend):** Mayur can reset it in the app. The friend then joins again and chooses a new PIN. They should do it soon, as the name is open until then.
- **Forgotten PIN (Mayur):** run this in the SQL Editor with your own 4 digits, then delete the query. Join again on every phone.

```sql
select private.set_pin('Mayur', '0000');
```

- **5 wrong PINs** lock that name for 15 minutes. Phones that already joined keep working.
- **A free project pauses after about a week without use.** Open the app every few days before the trip. If it pauses, open Supabase and click **Restore**. Your data is kept.
- **There are no automatic backups on the Free plan.** Export the expenses as CSV from the app during and after the trip, and keep your original photos.
- **Photos** stop at 900 MB in total, just below the free 1 GB.

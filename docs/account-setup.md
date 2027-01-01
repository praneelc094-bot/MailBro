# Account setup for sign-in (Phase 1)

Hey Mail signs in to Google and Microsoft directly from the phone. Each service
needs to know about the app first. You do this once, in your own accounts.

## Google (Gmail)

Do this signed in as **the Gmail account Hey Mail should read**. Google's
"Personal" mode only works for the account that creates the project.

1. Open <https://console.cloud.google.com> and create a project named `Hey Mail`.
2. **APIs & Services → Library**: search **Gmail API** and click **Enable**.
3. **Google Auth Platform** (the OAuth consent screen): click **Get started**.
   - App name `Hey Mail`, and your own email as the support email.
   - Audience: pick **Personal** if it's offered. Personal apps need no Google
     review, skip the "unverified app" warning, and their sign-ins don't expire
     after 7 days. You can only choose it now; it can't be switched to later.
   - If Personal isn't offered, pick **External** and add yourself under **Test
     users**. You'd then have to sign in again every 7 days.
4. **Data access → Add or remove scopes**: add
   `https://www.googleapis.com/auth/gmail.modify` and save.
5. **Clients → Create client**, type **Android**:
   - Package name: `com.praneelstg.heymail`
   - SHA-1 certificate fingerprint: on <https://expo.dev>, open project
     **hey-mail → Credentials → Android → com.praneelstg.heymail**, and copy the
     keystore's **SHA-1 fingerprint**.

Nothing needs copying back into the app. Google recognises it by the package
name and SHA-1.

### More than one Google account

**Personal** only works for the account that owns the project. For others, use an
**External** project (if yours is Personal, make a new project and repeat the steps
above with External; the package name and SHA-1 can only be in one project, so delete
the old Android client first).

- While its publishing status is **Testing**, add each account under **Audience → Test
  users**. Every account then has to sign in again after 7 days.
- **Audience → Publish app** ("In production") ends the 7-day limit. Google then shows a
  "hasn't verified this app" warning when an account is added: **Advanced → Go to Hey
  Mail**. Don't submit it for verification; without it, up to 100 accounts can be added.
- A college or work account may need its admin to allow the app.

In Hey Mail, tap **Add another Google account**.

By voice, say which account with "account" after it: "delete promotions in my **college
account**" (also personal, work, gmail, or the name before the @), "in the **second
account**" (counted as on the screen), "only this mail of **this account**", "in **all
accounts**". Without one, a command covers all accounts.

## Microsoft (Outlook)

1. Open <https://entra.microsoft.com> → **App registrations → New registration**.
   (Microsoft may first ask you to set up a free Azure account or directory.)
   - Name: `Hey Mail`
   - Supported account types: **Accounts in any organizational directory and
     personal Microsoft accounts**
   - Redirect URI: platform **Public client/native (mobile & desktop)**, value
     `heymail://auth`
2. **API permissions → Add a permission → Microsoft Graph → Delegated**: add
   `Mail.ReadWrite` and `offline_access` (`User.Read` is already there).
3. From **Overview**, copy the **Application (client) ID**.
4. In the MailBro folder, copy `.env.example` to `.env.local` and set
   `EXPO_PUBLIC_MS_CLIENT_ID=<that ID>`. Restart `npm start` afterwards.

A college or work Microsoft account may need its IT admin to approve the app.
A personal outlook.com or hotmail.com account won't.

## Then

1. Install the new development build on the phone (Google sign-in needed new
   native code).
2. Run `npm start`, open Hey Mail, and tap **Connect** next to Gmail and Outlook.
3. Your unread mail from both accounts should appear in one list. Pull down to
   refresh.

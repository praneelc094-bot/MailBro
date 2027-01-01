package com.praneelstg.heymail.googleaccounts

import android.accounts.Account
import android.content.Context
import com.google.android.gms.auth.GoogleAuthException
import com.google.android.gms.auth.GoogleAuthUtil
import com.google.android.gms.auth.UserRecoverableAuthException
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import kotlin.concurrent.thread

/**
 * Access tokens for any Google account that has allowed this app. The sign-in library only
 * gives them for the account that signed in last. Used by src/auth/google.ts.
 */
class GoogleAccountsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HeyMailGoogleAccounts")

    AsyncFunction("getToken") { email: String, scope: String, promise: Promise ->
      inBackground(promise) { context ->
        GoogleAuthUtil.getToken(context, Account(email, "com.google"), "oauth2:$scope")
      }
    }

    // Forget a token that stopped working, so the next one is new.
    AsyncFunction("clearToken") { token: String, promise: Promise ->
      inBackground(promise) { context ->
        GoogleAuthUtil.clearToken(context, token)
        null
      }
    }
  }

  // On its own thread: it may wait for the network, and other calls shouldn't wait for it.
  private fun inBackground(promise: Promise, work: (Context) -> String?) {
    thread {
      try {
        promise.resolve(work(requireNotNull(appContext.reactContext)))
      } catch (error: UserRecoverableAuthException) {
        promise.reject("NEEDS_SIGN_IN", "Google needs you to sign in again.", error)
      } catch (error: GoogleAuthException) {
        promise.reject("GOOGLE_REFUSED", error.message, error)
      } catch (error: IOException) {
        promise.reject("NETWORK", "Network request failed", error)
      } catch (error: Throwable) {
        promise.reject("GOOGLE_FAILED", error.message, error)
      }
    }
  }
}

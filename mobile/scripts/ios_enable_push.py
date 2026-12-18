#!/usr/bin/env python3
"""Turn on push notifications in the freshly generated iOS project.

The iOS project is not committed: every Codemagic build runs `npx cap add ios`,
which writes Capacitor's bare template. So anything push needs has to be added
here, on every build, or it is silently missing from the app Apple receives:

1. App/App.entitlements with aps-environment = production, and the App target
   pointed at it (CODE_SIGN_ENTITLEMENTS). Without it iOS never hands the app a
   device token, so no notification can reach the phone.
2. UIBackgroundModes -> remote-notification in Info.plist, so a notification
   that arrives while the app is closed is still handed to it.
3. The three AppDelegate methods the FirebaseMessaging plugin listens for.
   Without them the token never reaches Firebase.
4. GoogleService-Info.plist added to the App target's resources. Copying the
   file into the folder is not enough: Capacitor's template lists every file
   it bundles, so an unlisted file never reaches the app and Firebase closes
   the app on launch (Oyun 1.1 (16) crashed this way in TestFlight).

Run from the mobile/ folder after `npx cap sync ios`. Safe to run twice.
"""

import plistlib
import re
import sys
from pathlib import Path

APP = Path("ios/App/App")
PBXPROJ = Path("ios/App/App.xcodeproj/project.pbxproj")
ENTITLEMENTS_PATH = "App/App.entitlements"

DELEGATE_METHODS = """
    // Push notifications: hand the APNs token and background pushes to the
    // FirebaseMessaging plugin. Added by mobile/scripts/ios_enable_push.py.
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        NotificationCenter.default.post(name: Notification.Name.init("didReceiveRemoteNotification"), object: completionHandler, userInfo: userInfo)
    }
"""


def fail(msg: str) -> None:
    print(f"ios_enable_push: {msg}", file=sys.stderr)
    sys.exit(1)


def write_entitlements() -> None:
    path = APP / "App.entitlements"
    data = {}
    if path.exists():
        with path.open("rb") as f:
            data = plistlib.load(f)
    data["aps-environment"] = "production"
    with path.open("wb") as f:
        plistlib.dump(data, f)
    print(f"✓ {path}: aps-environment = production")


def point_target_at_entitlements() -> None:
    text = PBXPROJ.read_text()
    if f"CODE_SIGN_ENTITLEMENTS = {ENTITLEMENTS_PATH};" in text:
        print("✓ CODE_SIGN_ENTITLEMENTS already set")
        return
    # INFOPLIST_FILE = App/Info.plist appears only in the App target's Debug
    # and Release build settings, so it marks exactly where the setting goes.
    pattern = re.compile(r"^(\s*)INFOPLIST_FILE = App/Info\.plist;", re.M)
    count = len(pattern.findall(text))
    if count == 0:
        fail("could not find the App target's build settings in project.pbxproj")
    text = pattern.sub(
        lambda m: f"{m.group(1)}CODE_SIGN_ENTITLEMENTS = {ENTITLEMENTS_PATH};\n{m.group(0)}",
        text,
    )
    PBXPROJ.write_text(text)
    print(f"✓ CODE_SIGN_ENTITLEMENTS set on {count} build configuration(s)")


def add_background_mode() -> None:
    path = APP / "Info.plist"
    with path.open("rb") as f:
        info = plistlib.load(f)
    modes = info.get("UIBackgroundModes", [])
    if "remote-notification" not in modes:
        modes.append("remote-notification")
    info["UIBackgroundModes"] = modes
    with path.open("wb") as f:
        plistlib.dump(info, f)
    print(f"✓ Info.plist UIBackgroundModes = {modes}")


def patch_app_delegate() -> None:
    path = APP / "AppDelegate.swift"
    text = path.read_text()
    if "capacitorDidRegisterForRemoteNotifications" in text:
        print("✓ AppDelegate already forwards push tokens")
        return
    end = text.rstrip().rfind("}")
    if end == -1:
        fail("AppDelegate.swift has no closing brace")
    text = text[:end] + DELEGATE_METHODS + "\n" + text[end:]
    path.write_text(text)
    print("✓ AppDelegate forwards push tokens to FirebaseMessaging")


# Fixed ids for the two project entries this script adds. Any 24 hex digits
# work as long as they are unique in the project; fixed ones keep reruns safe.
PLIST_FILE_REF = "C07E4F1A0000000000000001"
PLIST_BUILD_FILE = "C07E4F1A0000000000000002"


def add_firebase_plist_to_project() -> None:
    text = PBXPROJ.read_text()
    if "GoogleService-Info.plist in Resources" in text:
        print("✓ GoogleService-Info.plist already in the App target's resources")
        return

    def insert_after(marker: str, line: str, what: str) -> None:
        nonlocal text
        if marker not in text:
            fail(f"could not find {what} in project.pbxproj")
        text = text.replace(marker, marker + line, 1)

    insert_after(
        "/* Begin PBXBuildFile section */\n",
        f"\t\t{PLIST_BUILD_FILE} /* GoogleService-Info.plist in Resources */ = "
        f"{{isa = PBXBuildFile; fileRef = {PLIST_FILE_REF} /* GoogleService-Info.plist */; }};\n",
        "the build file list",
    )
    insert_after(
        "/* Begin PBXFileReference section */\n",
        f"\t\t{PLIST_FILE_REF} /* GoogleService-Info.plist */ = "
        f"{{isa = PBXFileReference; lastKnownFileType = text.plist.xml; "
        f'path = "GoogleService-Info.plist"; sourceTree = "<group>"; }};\n',
        "the file reference list",
    )

    # The App group (path = App) and the App target's Resources phase each
    # appear once in Capacitor's template.
    group = re.search(
        r"(/\* App \*/ = \{\s*isa = PBXGroup;\s*children = \(\n)", text
    )
    if not group:
        fail("could not find the App group in project.pbxproj")
    text = (
        text[: group.end()]
        + f"\t\t\t\t{PLIST_FILE_REF} /* GoogleService-Info.plist */,\n"
        + text[group.end():]
    )
    phases = list(
        re.finditer(r"/\* Resources \*/ = \{\s*isa = PBXResourcesBuildPhase;\s*"
                    r"buildActionMask = \d+;\s*files = \(\n", text)
    )
    if len(phases) != 1:
        fail(f"expected one Resources build phase, found {len(phases)}")
    end = phases[0].end()
    text = (
        text[:end]
        + f"\t\t\t\t{PLIST_BUILD_FILE} /* GoogleService-Info.plist in Resources */,\n"
        + text[end:]
    )
    PBXPROJ.write_text(text)
    print("✓ GoogleService-Info.plist added to the App target's resources")


def check_firebase_config() -> None:
    # The FirebaseMessaging plugin calls FirebaseApp.configure() when it loads,
    # and that crashes the app on launch if this file is missing. Better a red
    # build than an app that closes the moment it opens.
    if not (APP / "GoogleService-Info.plist").exists():
        fail("ios/App/App/GoogleService-Info.plist is missing — the app would crash on launch")
    print("✓ GoogleService-Info.plist in place")


if __name__ == "__main__":
    for p in (APP, PBXPROJ):
        if not p.exists():
            fail(f"{p} not found — run from mobile/ after `npx cap sync ios`")
    write_entitlements()
    point_target_at_entitlements()
    add_background_mode()
    patch_app_delegate()
    check_firebase_config()
    add_firebase_plist_to_project()

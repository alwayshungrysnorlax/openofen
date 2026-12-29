import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            // No URL handling on purpose: nothing from outside may trigger anything here.
            CapacitorView()
                .ignoresSafeArea()
        }
    }
}

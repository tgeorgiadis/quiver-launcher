cask "quiver-launcher" do
  version "4.2.0"

  on_macos do
    sha256 "079427d0b56e2069278e1dec8f1e0fb71774869a5201f618f835b5adc9310943"

    url "https://github.com/tgeorgiadis/quiver-launcher/releases/download/v#{version}/QuiverLauncher_#{version}_universal.dmg",
        verified: "github.com/tgeorgiadis/quiver-launcher/"

    app "Quiver Launcher.app"

    zap trash: [
      "~/Library/Application Support/com.quiverlauncher.app",
      "~/Library/Caches/com.quiverlauncher.app",
      "~/Library/Preferences/com.quiverlauncher.app.plist",
      "~/Library/Saved Application State/com.quiverlauncher.app.savedState",
      "~/Library/WebKit/com.quiverlauncher.app",
    ]
  end

  on_linux do
    depends_on arch: :x86_64

    sha256 "00ccc6eeeb23008d52d9cec58e6b22366bbc2aa09863c7e68abadacec42a8431"

    url "https://github.com/tgeorgiadis/quiver-launcher/releases/download/v#{version}/QuiverLauncher_#{version}_amd64.AppImage",
        verified: "github.com/tgeorgiadis/quiver-launcher/"

    app_image "QuiverLauncher_#{version}_amd64.AppImage", target: "Quiver Launcher.AppImage"

    zap trash: [
      "~/.cache/com.quiverlauncher.app",
      "~/.config/com.quiverlauncher.app",
      "~/.local/share/com.quiverlauncher.app",
    ]
  end

  name "Quiver Launcher"
  desc "Launcher for installing, updating and playing PC ports and recompilations"
  homepage "https://quiverlauncher.com/"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
end

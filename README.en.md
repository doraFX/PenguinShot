# PenguinShot

A Manifest V3 extension for Chrome. Capture the viewport, an element, a scrolling selection or a full page. Set a custom viewport and scale, or freeze a hover menu before taking a shot.

[简体中文](README.md) · [Download v1.0.0](https://github.com/doraFX/PenguinShot/raw/main/dist/PenguinShot-1.0.0.zip)

## Install

Extract the ZIP. Open `chrome://extensions/`, enable Developer mode, click **Load unpacked** and select the folder containing `manifest.json`. A cloned repository works directly. Keep that folder in place.

## Capture

- **Alt + Shift + S** captures the viewport. A 1920 × 1080 viewport at 2× produces 3840 × 2160 pixels.
- **Alt + Shift + F** toggles freeze. Press again to resume after capturing.
- **Alt + Shift + R** starts a selection. Hold the left mouse button and scroll or drag near the upper or lower edge. Release to save. Shift-click the region menu item for the preview cropper.
- **Alt + Shift + E** selects an element. Use the wheel or arrow keys to change the selected nesting level.
- Choose full page from the capture menu to stitch a long page. Press Esc to cancel selection. Configure shortcuts at `chrome://extensions/shortcuts`.

Chrome may show a debugging banner. Restricted pages cannot be captured. Infinite feeds and virtualized lists can prevent a complete capture. Reduce scale or select a smaller range for very large pages.

## Local data and packaging

Screenshots are downloaded locally. The extension stores settings and up to 20 recent entries, including thumbnails, page titles and URLs. Clearing the list does not delete downloaded files. See [privacy and permissions](PRIVACY.md).

Run `./scripts/package.ps1` with PowerShell and Node.js to validate and package the extension. No npm dependencies are needed. [Inter font license](fonts/OFL.txt).

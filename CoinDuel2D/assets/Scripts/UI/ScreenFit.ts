import { macro, ResolutionPolicy, screen, sys, view } from 'cc';
import { AndroidBack } from './AndroidBack';
import { JuiceKit } from './JuiceKit';

export const DESIGN_W = 1280;
export const DESIGN_H = 720;

/**
 * Landscape-first 16:9 responsive framing across Main Menu, Level Mode, and Ladder Mode:
 *   wider than 16:9 (ultrawide desktop, modern phones in landscape) -> FIXED_HEIGHT (720 tall, extra width at sides)
 *   narrower than 16:9 (4:3 tablets, 16:10 laptops)                -> FIXED_WIDTH  (1280 wide, extra height top/bottom)
 *
 * Nothing is ever cropped: every layout reads `view.getVisibleSize()` and the extra space is
 * absorbed by the side HUD panels / nav rail. On phones the game locks to LANDSCAPE.
 */
export class ScreenFit {
    private static _installed = false;
    private static _policy = -1;
    private static _dispatching = false;

    public static install(): void {
        if (sys.isMobile && sys.isBrowser) {
            view.setOrientation(macro.ORIENTATION_LANDSCAPE);
        }
        // Every scene calls install() first, so it is also the one place for app-wide setup.
        AndroidBack.install();
        JuiceKit.quietConsole();
        ScreenFit._fitPreviewContainer();
        ScreenFit.apply();
        if (ScreenFit._installed) return;
        ScreenFit._installed = true;
        const refit = () => {
            ScreenFit._fitPreviewContainer();
            ScreenFit.apply();
        };
        screen.on('window-resize', refit);
        screen.on('orientation-change', refit);
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', refit);
        }
    }

    /** True when the visible area is landscape (width >= height). */
    public static get isLandscape(): boolean {
        const v = view.getVisibleSize();
        return v.width >= v.height;
    }

    /**
     * Cocos Creator 3.8.8 preview stamps an inline 1280x800 box onto #GameDiv. Stretch #GameDiv
     * to the full browser viewport so the canvas fills the window with zero scrolling;
     * the resolution policy below keeps the 16:9 safe area uncropped.
     */
    private static _fitPreviewContainer(): void {
        if (typeof document === 'undefined' || typeof window === 'undefined') return;
        const gameDiv = document.getElementById('GameDiv');
        if (!gameDiv) return;
        const vv = (window as unknown as { visualViewport?: { width: number; height: number } }).visualViewport;
        let vw = Math.max(320, Math.round(vv?.width || window.innerWidth || 0));
        let vh = Math.max(240, Math.round(vv?.height || window.innerHeight || 0));
        // Creator preview puts a ~47px toolbar above the game; only use the space below it.
        const top = Math.max(0, Math.round(gameDiv.getBoundingClientRect().top));
        if (top > 0 && top < vh * 0.25) vh = Math.max(240, vh - top);
        if (gameDiv.style.width !== `${vw}px` || gameDiv.style.height !== `${vh}px`) {
            gameDiv.style.width = `${vw}px`;
            gameDiv.style.height = `${vh}px`;
            gameDiv.style.margin = '0';
            gameDiv.style.background = '#0D1015';
            // Tell the engine the container changed (otherwise a fresh load keeps the stale emulated width).
            if (!ScreenFit._dispatching) {
                ScreenFit._dispatching = true;
                setTimeout(() => {
                    try { window.dispatchEvent(new Event('resize')); } finally { ScreenFit._dispatching = false; }
                }, 0);
            }
        }
        if (document.body) {
            document.body.style.background = '#0D1015';
            document.body.style.overflow = 'hidden';
        }
    }

    /** Re-pick the resolution policy for the current window aspect. */
    public static apply(): void {
        const size = screen.windowSize;
        if (!size || size.width <= 0 || size.height <= 0) return;
        const aspect = size.width / size.height;
        const policy = aspect >= DESIGN_W / DESIGN_H
            ? ResolutionPolicy.FIXED_HEIGHT
            : ResolutionPolicy.FIXED_WIDTH;
        if (policy === ScreenFit._policy) return;
        ScreenFit._policy = policy;
        view.setDesignResolutionSize(DESIGN_W, DESIGN_H, policy);
    }
}

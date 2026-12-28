import { macro, ResolutionPolicy, screen, sys, view } from 'cc';
import { AndroidBack } from './AndroidBack';
import { JuiceKit } from './JuiceKit';

const DESIGN_W = 720;
const DESIGN_H = 1280;

/**
 * Portrait-first 9:16 responsive framing across Main Menu, Level Mode, and Ladder Mode:
 *   wider than 9:16 (desktop / tablet) -> FIXED_HEIGHT (1280 tall, centered portrait app frame)
 *   taller than 9:16 (modern phones)   -> FIXED_WIDTH  (720 wide, extra safe height top/bottom)
 *
 * On phones/tablets the game locks to PORTRAIT so both Level Mode and Ladder Mode match
 * the SC Mobile portrait UI layout cleanly.
 */
export class ScreenFit {
    private static _installed = false;
    private static _policy = -1;

    public static install(): void {
        if (sys.isMobile && sys.isBrowser) {
            view.setOrientation(macro.ORIENTATION_PORTRAIT);
        }
        // Every scene calls install() first, so it is also the one place for app-wide setup.
        AndroidBack.install();
        JuiceKit.quietConsole();
        ScreenFit._fitPreviewContainer();
        ScreenFit.apply();
        if (ScreenFit._installed) return;
        ScreenFit._installed = true;
        screen.on('window-resize', () => {
            ScreenFit._fitPreviewContainer();
            ScreenFit.apply();
        });
        screen.on('orientation-change', () => {
            ScreenFit._fitPreviewContainer();
            ScreenFit.apply();
        });
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', () => {
                ScreenFit._fitPreviewContainer();
                ScreenFit.apply();
            });
        }
    }

    /**
     * Cocos Creator 3.8.8 preview stamps an inline 1280x800 box onto #GameDiv, which
     * crops portrait viewports horizontally. Resize #GameDiv into a clean 9:16 portrait
     * frame (full-bleed on portrait phones, centered 9:16 phone frame on desktop).
     */
    private static _fitPreviewContainer(): void {
        if (typeof document === 'undefined' || typeof window === 'undefined') return;
        const gameDiv = document.getElementById('GameDiv');
        if (!gameDiv) return;
        const vv = (window as unknown as { visualViewport?: { width: number; height: number } }).visualViewport;
        const vw = Math.max(320, Math.round(vv?.width || window.innerWidth || 0));
        const vh = Math.max(480, Math.round(vv?.height || window.innerHeight || 0));
        const targetW = vw <= vh ? vw : Math.min(vw, Math.round(vh * (DESIGN_W / DESIGN_H)));
        const targetH = vh;
        if (gameDiv.style.width !== `${targetW}px` || gameDiv.style.height !== `${targetH}px`) {
            gameDiv.style.width = `${targetW}px`;
            gameDiv.style.height = `${targetH}px`;
            gameDiv.style.margin = '0 auto';
            gameDiv.style.background = '#061854';
        }
    }

    /** Re-pick the resolution policy for the current window aspect. */
    public static apply(): void {
        // windowSize already reports the rotated size when the landscape lock rotates the frame.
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

import { registerSW } from 'virtual:pwa-register';
import * as audioEngine from './index';

declare global {
  interface Window {
    __michaelAudioEngine?: typeof audioEngine;
  }
}

window.__michaelAudioEngine = audioEngine;
window.dispatchEvent(new CustomEvent('michael-audio-engine-ready', { detail: audioEngine }));

registerSW({ immediate: true });

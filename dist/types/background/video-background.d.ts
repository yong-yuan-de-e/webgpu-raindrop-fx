import type { RaindropRenderer } from '../core/renderer.js';
export interface VideoBackgroundOptions {
    onStatus?: (message: string) => void;
    /** 运行期背景合成失败（例如 GPU validation）时上报；加载失败由 loadSource() 抛出。 */
    onError?: (message: string) => void;
}
/** 文件选择框的 accept 之外再兜一层：有些系统对本地视频给不出 MIME。 */
export declare function isVideoFile(file: File): boolean;
export declare class VideoBackground {
    private readonly renderer;
    private readonly onStatus?;
    private readonly onError?;
    private readonly supportsFrameCallback;
    private active;
    private frameHandle;
    private frameElement;
    private revision;
    private pending;
    private acceptFrames;
    private generation;
    private loading;
    private suspended;
    private suspendedWasPlaying;
    private lastSubmittedKey;
    private lastFallbackTime;
    private destroyed;
    /** 主动结束过期事务的加载等待，确保临时资源得到释放。 */
    private readonly loadCancels;
    constructor(renderer: RaindropRenderer, options?: VideoBackgroundOptions);
    get activeVideo(): HTMLVideoElement | null;
    /** 有活跃视频或正在加载：切图片时需要先暂停/取消。 */
    get busy(): boolean;
    /** 递增事务编号，并主动取消所有旧事务仍在等待的加载。 */
    private bumpGeneration;
    loadSource(source: string | Blob): Promise<void>;
    attach(element: HTMLVideoElement): Promise<void>;
    /** 主循环在 render 之前调用；只提交最新帧，不自己推进模拟。 */
    beforeRender(): void;
    /** 用户暂停 / 页面隐藏：停帧接收；组件自建的视频同时暂停，宿主视频不动。 */
    pause(): void;
    /** 用户继续 / 页面恢复：组件自建视频继续播放；宿主视频只恢复帧接收。 */
    resume(): void;
    /** 切回图片前暂时停住视频；图片加载失败时用 resumeAfterImageSwitch() 恢复。 */
    suspendForImageSwitch(): void;
    /** 图片加载失败：恢复旧视频（如果它之前在播）。 */
    resumeAfterImageSwitch(): void;
    /** 放弃视频素材（切回图片成功或页面销毁）；不销毁共享的 renderer/compositor。 */
    clear(): void;
    destroy(): void;
    private pauseElement;
    private createVideoElement;
    private waitForLoaded;
    private installActive;
    private disposeElement;
    private startFrameCallback;
    private stopFrameCallback;
    private cssViewport;
    /** 只让视频做底图：不叠加验证页的暮色，氛围 opacity=0。 */
    private videoParameters;
}

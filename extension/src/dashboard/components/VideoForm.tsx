import { useId, useState, type DragEvent, type KeyboardEvent } from "react";
import { Film, Image as ImageIcon, X, Plus, Clock } from "lucide-react";
import { validateShipinhaoTitle } from "@shared/validate";
import type { PlatformId } from "@shared/types";

export interface SelectedMediaState {
  videoFile: File | null;
  videoPreviewUrl: string;
  coverFile: File | null;
  coverPreviewUrl: string;
  horizontalCoverFile: File | null;
  horizontalCoverPreviewUrl: string;
}

interface VideoFormProps {
  media: SelectedMediaState;
  title: string;
  description: string;
  tags: string[];
  publishTime: string;
  selectedPlatforms: PlatformId[];
  onVideoChange: (file: File | null) => void;
  onCoverChange: (role: "cover" | "horizontalCover", file: File | null) => void;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onTagsChange: (tags: string[]) => void;
  onPublishTimeChange: (value: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function VideoForm({
  media,
  title,
  description,
  tags,
  publishTime,
  selectedPlatforms,
  onVideoChange,
  onCoverChange,
  onTitleChange,
  onDescriptionChange,
  onTagsChange,
  onPublishTimeChange,
}: VideoFormProps) {
  const [tagDraft, setTagDraft] = useState("");
  const [isDraggingVideo, setIsDraggingVideo] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);

  const videoInputId = useId();
  const coverInputId = useId();
  const hCoverInputId = useId();
  const titleId = useId();
  const descId = useId();
  const tagInputId = useId();
  const scheduleId = useId();

  const needsShipinhaoCheck = selectedPlatforms.includes("shipinhao");
  const shipinhaoTitleError = needsShipinhaoCheck ? validateShipinhaoTitle(title) : null;
  const showHorizontalCover =
    selectedPlatforms.includes("shipinhao") || selectedPlatforms.includes("bilibili");

  const handleVideoDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingVideo(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("video/")) {
      onVideoChange(file);
    }
  };

  const commitTag = () => {
    const cleaned = tagDraft.trim().replace(/^#/, "");
    if (!cleaned) return;
    if (!tags.includes(cleaned)) {
      onTagsChange([...tags, cleaned]);
    }
    setTagDraft("");
  };

  const handleTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commitTag();
    }
  };

  return (
    <section aria-labelledby="video-content-heading" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
      <h2 id="video-content-heading" className="mb-4 text-base font-semibold text-slate-900">
        短视频内容与素材
      </h2>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 左栏：视频与封面上传 */}
        <div className="space-y-4 lg:col-span-5">
          <div>
            <label htmlFor={videoInputId} className="mb-1.5 block text-sm font-medium text-slate-700">
              视频文件 <span className="text-rose-500" aria-hidden="true">*</span>
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingVideo(true);
              }}
              onDragLeave={() => setIsDraggingVideo(false)}
              onDrop={handleVideoDrop}
              className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
                isDraggingVideo
                  ? "border-indigo-500 bg-indigo-50/50"
                  : "border-slate-300 bg-slate-50/70"
              }`}
            >
              {media.videoFile ? (
                <div className="space-y-3">
                  <video
                    src={media.videoPreviewUrl}
                    controls
                    className="max-h-56 w-full rounded-lg bg-black object-contain"
                  />
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800">{media.videoFile.name}</p>
                      <p className="text-slate-500">{formatBytes(media.videoFile.size)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onVideoChange(null)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-100"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>移除</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-6 text-center">
                  <Film className="mb-2 h-8 w-8 text-indigo-500" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-700">拖拽视频文件到此处，或点击选择</p>
                  <p className="mt-1 text-xs text-slate-400">支持 MP4 / MOV / WebM，大文件通过本地流式分片注入</p>
                  <label
                    htmlFor={videoInputId}
                    className="mt-3 inline-flex min-h-[38px] cursor-pointer items-center rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    选择视频文件
                  </label>
                </div>
              )}
              <input
                id={videoInputId}
                type="file"
                accept="video/*"
                className="visually-hidden"
                onChange={(e) => onVideoChange(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>

          <div className={`grid gap-3 ${showHorizontalCover ? "grid-cols-2" : "grid-cols-1"}`}>
            <div>
              <label htmlFor={coverInputId} className="mb-1.5 block text-xs font-medium text-slate-700">
                竖版 / 默认封面（可选）
              </label>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                {media.coverFile ? (
                  <div className="space-y-2">
                    <img
                      src={media.coverPreviewUrl}
                      alt={media.coverFile.name}
                      className="h-28 w-full rounded-lg object-cover"
                    />
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-slate-600">{media.coverFile.name}</span>
                      <button
                        type="button"
                        onClick={() => onCoverChange("cover", null)}
                        className="text-rose-600 hover:underline"
                      >
                        移除
                      </button>
                    </div>
                  </div>
                ) : (
                  <label
                    htmlFor={coverInputId}
                    className="flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-1 text-xs text-slate-500 hover:text-indigo-600"
                  >
                    <ImageIcon className="h-5 w-5" aria-hidden="true" />
                    <span>点击上传封面图</span>
                  </label>
                )}
                <input
                  id={coverInputId}
                  type="file"
                  accept="image/*"
                  className="visually-hidden"
                  onChange={(e) => onCoverChange("cover", e.target.files?.[0] ?? null)}
                />
              </div>
            </div>

            {showHorizontalCover && (
              <div>
                <label htmlFor={hCoverInputId} className="mb-1.5 block text-xs font-medium text-slate-700">
                  横版封面（视频号 / B站可选）
                </label>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {media.horizontalCoverFile ? (
                    <div className="space-y-2">
                      <img
                        src={media.horizontalCoverPreviewUrl}
                        alt={media.horizontalCoverFile.name}
                        className="h-28 w-full rounded-lg object-cover"
                      />
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-slate-600">
                          {media.horizontalCoverFile.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => onCoverChange("horizontalCover", null)}
                          className="text-rose-600 hover:underline"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label
                      htmlFor={hCoverInputId}
                      className="flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-1 text-xs text-slate-500 hover:text-indigo-600"
                    >
                      <ImageIcon className="h-5 w-5" aria-hidden="true" />
                      <span>上传 16:9 横版封面</span>
                    </label>
                  )}
                  <input
                    id={hCoverInputId}
                    type="file"
                    accept="image/*"
                    className="visually-hidden"
                    onChange={(e) => onCoverChange("horizontalCover", e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 右栏：标题、简介、标签、定时发布 */}
        <div className="space-y-4 lg:col-span-7">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor={titleId} className="text-sm font-medium text-slate-700">
                视频标题
              </label>
              <span className="text-xs text-slate-400">
                {title.length} 字{needsShipinhaoCheck ? "（视频号上限 16 字且不可含标点）" : ""}
              </span>
            </div>
            <input
              id={titleId}
              type="text"
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              onBlur={() => setTitleTouched(true)}
              aria-invalid={titleTouched && Boolean(shipinhaoTitleError)}
              aria-describedby={shipinhaoTitleError ? `${titleId}-hint` : undefined}
              placeholder="输入视频标题（各平台若超出上限将在对应参数中覆盖或截断）"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
            />
            {titleTouched && shipinhaoTitleError && (
              <p id={`${titleId}-hint`} className="mt-1 text-xs text-amber-700">
                提示：{shipinhaoTitleError}（也可在下方「微信视频号专属参数」单独覆盖短标题）
              </p>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor={descId} className="text-sm font-medium text-slate-700">
                视频简介 / 正文描述
              </label>
              <span className="text-xs text-slate-400">{description.length} 字</span>
            </div>
            <textarea
              id={descId}
              rows={4}
              value={description}
              onChange={(e) => onDescriptionChange(e.target.value)}
              placeholder="输入视频描述文案，支持与下方话题标签自动组合填入各平台..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <div>
            <label htmlFor={tagInputId} className="mb-1.5 block text-sm font-medium text-slate-700">
              话题标签（Tags）
            </label>
            <div className="flex gap-2">
              <input
                id={tagInputId}
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={handleTagKeyDown}
                placeholder="输入标签后按回车添加（例如：AI工具）"
                className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={commitTag}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>添加</span>
              </button>
            </div>
            {tags.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700"
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() => onTagsChange(tags.filter((t) => t !== tag))}
                      aria-label={`移除标签 ${tag}`}
                      className="rounded-full p-0.5 hover:bg-indigo-200"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor={scheduleId} className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <span>定时发布时间（可选，北京时间）</span>
            </label>
            <input
              id={scheduleId}
              type="text"
              value={publishTime}
              onChange={(e) => onPublishTimeChange(e.target.value)}
              placeholder="格式 YYYY-MM-DD HH:mm（留空则立即发布，至少提前 1 小时且不超过 14 天）"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

import { useEffect, useState } from "react";
import { normalizePublishHistory } from "@shared/publish-history";
import type { PublishHistoryRecord } from "@shared/types";
import { PUBLISH_HISTORY_STORAGE_KEY, readPublishHistory } from "@/shared/publish-history-store";

/** 发布历史（按新到旧）：首次读取本地存储，之后跟随后台任务写入实时更新 */
export function usePublishHistory(): PublishHistoryRecord[] {
  const [records, setRecords] = useState<PublishHistoryRecord[]>([]);

  useEffect(() => {
    let active = true;
    void readPublishHistory().then((list) => {
      if (active) setRecords(list);
    });

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== "local" || !changes[PUBLISH_HISTORY_STORAGE_KEY]) return;
      setRecords(normalizePublishHistory(changes[PUBLISH_HISTORY_STORAGE_KEY].newValue));
    };
    chrome.storage.onChanged.addListener(onStorageChanged);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(onStorageChanged);
    };
  }, []);

  return records;
}

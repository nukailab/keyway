# NUK AI Lab Keyway 維護規則

每次開工先讀 CONTRIBUTING.md。先說明修改原因與歸屬，混合需求拆成兩個 PR。

1. 通用功能與錯誤修復先在 henry753951/keyway 提 PR、補測試，等 CI 通過並合併。即使由 NUK 發現，也遵循此流程。
2. 核對 origin 是 nukailab/keyway、upstream 是 henry753951/keyway。工作區乾淨後執行下列檢查。

```sh
git fetch --prune upstream
git fetch --prune origin
git rev-parse upstream/main
git merge-base --is-ancestor upstream/main origin/main
```

3. 祖先檢查回傳 1 時，從 origin/main 建同步分支，執行 git merge --no-ff upstream/main。其他錯誤先排除。不得直接重設或強推。同步 PR 記下上游 SHA、衝突處理、CI 和回歸測試。使用 merge commit 合併，保留上游歷史。重新 fetch 並確認祖先檢查回傳 0。
4. 從更新後的 origin/main 開分支，才做 NUK 特有的 iDRAC、磁碟、硬體告警與監控畫面。合併前再核對一次上游。每次都測試登入、群組撤權、一般成員只能看到服務狀態、硬體明細限管理員，監控告警只在站內顯示。
5. 實際端點、帳號對照、部署參數和金鑰參照只進私有 GitOps。公開內容一律使用合成資料。程式合併不代表正式切換獲准。

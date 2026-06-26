# 鍐呴儴鐪嬫澘鍙戝竷鍨?BI 骞冲彴 鍓嶅悗绔ā鍧楁媶鍒嗕笌鑱旇皟椤哄簭

## 1. 鏂囨。璇存槑

鏈枃妗ｇ敤浜庢槑纭?V1 闃舵鍓嶅悗绔殑妯″潡鎷嗗垎鏂瑰紡銆佽亴璐ｈ竟鐣屻€佸紑鍙戜緷璧栧拰鑱旇皟椤哄簭锛岀洰鏍囨槸璁╁洟闃熻兘澶燂細

1. 鏄庣‘姣忎竴鍧楃敱璋佽礋璐?2. 鏄庣‘鍝簺妯″潡鍙互骞惰寮€鍙?3. 鏄庣‘鍝簺鍔熻兘蹇呴』鎸夐『搴忔墦閫?4. 鏄庣‘姣忚疆鑱旇皟鐨勭洰鏍囧拰楠屾敹鐐?
閫傜敤瑙掕壊锛?
1. 浜у搧缁忕悊
2. 鍓嶇寮€鍙?3. 鍚庣寮€鍙?4. 娴嬭瘯
5. 椤圭洰缁忕悊

---

## 2. 鎬讳綋鎷嗗垎鍘熷垯

### 2.1 鎷嗗垎鍘熷垯

1. 搴曞骇鑳藉姏鍏堣锛屼笟鍔¤兘鍔涘悗鎺ュ叆
2. 鍚庣浼樺厛瀹屾垚鈥滃璞℃ā鍨?+ 鏉冮檺妯″瀷 + 鏍稿績鎺ュ彛鈥?3. 鍓嶇浼樺厛瀹屾垚鈥滄鏋跺３瀛?+ 鏍稿績鍒楄〃椤?+ 缂栬緫鍣ㄩ〉鈥?4. 鐢ㄦ埛绔拰绠＄悊绔敖閲忚В鑰﹀紑鍙?5. 鑱旇皟鎸夆€滃厛绠＄悊绔棴鐜紝鍐嶇敤鎴风闂幆鈥濇帹杩?
### 2.2 鏍稿績閾捐矾

V1 鐨勬渶灏忛棴鐜摼璺槸锛?
`缁勭粐璐﹀彿 -> 鏉冮檺 -> 鏁版嵁婧?-> 鏁版嵁闆?-> 鐪嬫澘 -> 鍙戝竷 -> 鐢ㄦ埛鏌ョ湅 -> 瀵煎嚭 -> 鏃ュ織`

杩欐潯閾捐矾鍐冲畾浜嗚仈璋冮『搴忎笉鑳戒贡銆?
---

## 3. 鍓嶅悗绔ā鍧楁媶鍒嗘€昏

## 3.1 鍚庣妯″潡寤鸿

寤鸿鍚庣鎸変互涓嬫ā鍧楁媶鍒嗭細

1. `auth-service`
2. `org-service`
3. `permission-service`
4. `data-service`
5. `dashboard-service`
6. `publish-service`
7. `portal-service`
8. `audit-service`
9. `export-service`

濡傛灉鏄ā鍧楀寲鍗曚綋锛屼篃寤鸿鎸変笂杩版ā鍧楃粍缁囦唬鐮佺洰褰曞拰鍖呯粨鏋勩€?
## 3.2 鍓嶇妯″潡寤鸿

寤鸿鍓嶇鎸変互涓嬫ā鍧楁媶鍒嗭細

1. `admin-shell`
2. `portal-shell`
3. `org-module`
4. `permission-module`
5. `data-module`
6. `dashboard-module`
7. `publish-module`
8. `audit-module`
9. `common-components`

---

## 4. 鍚庣妯″潡鑱岃矗鍒掑垎

## 4.1 auth-service

### 鑱岃矗

1. 鐧诲綍
2. 鐧诲嚭
3. 褰撳墠鐢ㄦ埛淇℃伅
4. Token 鏍￠獙
5. 褰撳墠鑿滃崟鏉冮檺杩斿洖

### 鏍稿績鎺ュ彛

1. `/api/common/auth/login`
2. `/api/common/auth/logout`
3. `/api/common/auth/me`
4. `/api/common/auth/menus`

### 渚濊禆

1. 鐢ㄦ埛琛?2. 瑙掕壊鍏崇郴
3. 鍔熻兘鏉冮檺鍏崇郴

---

## 4.2 org-service

### 鑱岃矗

1. 閮ㄩ棬绠＄悊
2. 鐢ㄦ埛绠＄悊
3. 瑙掕壊绠＄悊
4. 鐢ㄦ埛褰掑睘鍏崇郴
5. 绠＄悊鍛樼瓑绾?
### 鏍稿績鎺ュ彛

1. `/api/admin/departments/...`
2. `/api/admin/users/...`
3. `/api/admin/roles/...`
4. `/api/admin/user-owner-relations/...`
5. `/api/admin/admin-levels/...`

### 渚濊禆

1. auth-service

---

## 4.3 permission-service

### 鑱岃矗

1. 鍔熻兘鏉冮檺
2. 鐪嬫澘璁块棶鏉冮檺
3. 琛岀骇鏁版嵁鏉冮檺
4. 瀛楁绾ф暟鎹潈闄?5. 鏉冮檺棰勮

### 鏍稿績鎺ュ彛

1. `/api/admin/permissions/tree`
2. `/api/admin/roles/{roleId}/permissions`
3. `/api/admin/dashboard-access-rules`
4. `/api/admin/data-rules`
5. `/api/admin/field-rules`
6. `/api/admin/permission-preview`

### 渚濊禆

1. org-service
2. data-service
3. dashboard-service

---

## 4.4 data-service

### 鑱岃矗

1. 鏁版嵁婧愮鐞?2. 鏂囦欢瀵煎叆
3. 鏁版嵁鍚屾
4. 鏁版嵁闆嗙鐞?5. 瀛楁鏄犲皠
6. 瀛楁鍒悕
7. 璁＄畻瀛楁
8. 鏁版嵁棰勮

### 鏍稿績鎺ュ彛

1. `/api/admin/data-sources/...`
2. `/api/admin/data-import/...`
3. `/api/admin/datasets/...`
4. `/api/admin/datasets/{id}/fields`
5. `/api/admin/datasets/{id}/field-mappings`
6. `/api/admin/datasets/{id}/computed-fields`

### 渚濊禆

1. auth-service
2. audit-service

---

## 4.5 dashboard-service

### 鑱岃矗

1. 鐪嬫澘涓诲璞＄鐞?2. 鐪嬫澘閰嶇疆瀛樺偍
3. 鐪嬫澘棰勮
4. 鐗堟湰绠＄悊
5. 缁勪欢閰嶇疆瑙ｆ瀽

### 鏍稿績鎺ュ彛

1. `/api/admin/dashboards`
2. `/api/admin/dashboards/{id}`
3. `/api/admin/dashboards/{id}/config`
4. `/api/admin/dashboards/{id}/preview`
5. `/api/admin/dashboards/{id}/versions`

### 渚濊禆

1. data-service
2. permission-service

---

## 4.6 publish-service

### 鑱岃矗

1. 鐩綍绠＄悊
2. 鍒嗙被绠＄悊
3. 鍙戝竷閰嶇疆
4. 鍙戝竷涓婄嚎
5. 涓嬬嚎褰掓。
6. 鎺ㄨ崘涓庢帓搴?
### 鏍稿績鎺ュ彛

1. `/api/admin/publish/catalogs/...`
2. `/api/admin/publish/categories/...`
3. `/api/admin/dashboards/{id}/publish-config`
4. `/api/admin/dashboards/{id}/publish`
5. `/api/admin/dashboards/{id}/offline`
6. `/api/admin/publish/recommendations`

### 渚濊禆

1. dashboard-service
2. permission-service
3. audit-service

---

## 4.7 portal-service

### 鑱岃矗

1. 鎴戠殑鐪嬫澘
2. 鏀惰棌
3. 鏈€杩戞煡鐪?4. 鐪嬫澘璇︽儏
5. 鐪嬫澘鏁版嵁鏌ヨ
6. 涓嬮捇鏌ヨ

### 鏍稿績鎺ュ彛

1. `/api/portal/dashboards`
2. `/api/portal/dashboards/{id}`
3. `/api/portal/dashboards/{id}/data`
4. `/api/portal/dashboards/{id}/drilldown`
5. `/api/portal/favorites`
6. `/api/portal/recent-dashboards`

### 渚濊禆

1. auth-service
2. publish-service
3. dashboard-service
4. permission-service
5. data-service

---

## 4.8 export-service

### 鑱岃矗

1. 鐪嬫澘瀵煎嚭
2. 瀵煎嚭浠诲姟璁板綍
3. 瀵煎嚭鏂囦欢鐢熸垚
4. 瀵煎嚭鏉冮檺鏍￠獙

### 鏍稿績鎺ュ彛

1. `/api/portal/dashboards/{id}/export`
2. `/api/portal/export-records`

### 渚濊禆

1. portal-service
2. permission-service
3. audit-service

---

## 4.9 audit-service

### 鑱岃矗

1. 鎿嶄綔鏃ュ織
2. 鍙戝竷鏃ュ織
3. 瀵煎嚭鏃ュ織
4. 鏉冮檺鍙樻洿鏃ュ織
5. 鍚屾鏃ュ織

### 鏍稿績鎺ュ彛

1. `/api/admin/logs/operations`
2. `/api/admin/logs/permission-changes`
3. `/api/admin/logs/exports`
4. `/api/admin/logs/data-sync`
5. `/api/admin/publish/logs`

### 渚濊禆

1. 鍚勪笟鍔℃ā鍧楀啓鍏ユ棩蹇?
---

## 5. 鍓嶇妯″潡鑱岃矗鍒掑垎

## 5.1 admin-shell

### 鑱岃矗

1. 绠＄悊绔暣浣撴鏋?2. 涓€绾у鑸?3. 椤堕儴鏍?4. 鏉冮檺璺敱鎺у埗
5. 鍏ㄥ眬娑堟伅鎻愮ず

### 渚濊禆

1. auth-service
2. 鏉冮檺鑿滃崟鎺ュ彛

---

## 5.2 portal-shell

### 鑱岃矗

1. 鐢ㄦ埛绔暣浣撴鏋?2. 宸︿晶娑堣垂瀵艰埅
3. 鍏ㄥ眬鎼滅储鍏ュ彛
4. 鐢ㄦ埛涓績鍜岄€€鍑?
### 渚濊禆

1. auth-service

---

## 5.3 org-module

### 鑱岃矗

1. 閮ㄩ棬绠＄悊椤?2. 鐢ㄦ埛绠＄悊椤?3. 瑙掕壊绠＄悊椤?4. 褰掑睘鍏崇郴椤?5. 绠＄悊鍛樼瓑绾ч〉

### 渚濊禆

1. org-service

---

## 5.4 permission-module

### 鑱岃矗

1. 鍔熻兘鏉冮檺椤?2. 鐪嬫澘璁块棶鏉冮檺椤?3. 琛岀骇鏉冮檺椤?4. 瀛楁绾ф潈闄愰〉
5. 鏉冮檺棰勮椤?
### 渚濊禆

1. permission-service
2. org-service
3. dashboard-service
4. data-service

---

## 5.5 data-module

### 鑱岃矗

1. 鏁版嵁婧愮鐞嗛〉
2. 鏂囦欢瀵煎叆椤?寮圭獥
3. 鏁版嵁闆嗙鐞嗛〉
4. 瀛楁娌荤悊椤?5. 璁＄畻瀛楁椤?6. 鍚屾鏃ュ織椤?
### 渚濊禆

1. data-service

---

## 5.6 dashboard-module

### 鑱岃矗

1. 鐪嬫澘鍒楄〃椤?2. 鐪嬫澘缂栬緫鍣ㄩ〉
3. 鐪嬫澘棰勮椤?4. 鐗堟湰绠＄悊椤?
### 渚濊禆

1. dashboard-service
2. data-service

---

## 5.7 publish-module

### 鑱岃矗

1. 鐩綍绠＄悊椤?2. 鍒嗙被绠＄悊椤?3. 鍙戝竷閰嶇疆椤?4. 鎺ㄨ崘涓庢帓搴忛〉
5. 鍙戝竷鏃ュ織椤?
### 渚濊禆

1. publish-service
2. dashboard-service
3. permission-service

---

## 5.8 audit-module

### 鑱岃矗

1. 鎿嶄綔鏃ュ織椤?2. 鏉冮檺鍙樻洿鏃ュ織椤?3. 瀵煎嚭鏃ュ織椤?4. 鍚屾鏃ュ織椤?
### 渚濊禆

1. audit-service

---

## 5.9 common-components

### 鑱岃矗

1. 閫氱敤琛ㄦ牸
2. 閫氱敤鎼滅储绛涢€夊尯
3. 鐩綍鏍?4. 鏉冮檺瀵硅薄閫夋嫨鍣?5. 鍥捐〃閰嶇疆闈㈡澘
6. 绌虹姸鎬佺粍浠?7. 鏃犳潈闄愮粍浠?
---

## 6. 鎺ㄨ崘鐮斿彂鍒嗙粍鏂瑰紡

## 6.1 鍚庣鍒嗗伐寤鸿

### 鍚庣 A锛氳处鍙蜂笌鏉冮檺

璐熻矗锛?
1. auth-service
2. org-service
3. permission-service

### 鍚庣 B锛氭暟鎹腑蹇?
璐熻矗锛?
1. data-service
2. 鍚屾浠诲姟鍩虹鑳藉姏

### 鍚庣 C锛氱湅鏉夸笌鍙戝竷

璐熻矗锛?
1. dashboard-service
2. publish-service
3. portal-service
4. export-service
5. audit-service 涓氬姟鎺ュ叆

---

## 6.2 鍓嶇鍒嗗伐寤鸿

### 鍓嶇 A锛氱鐞嗙鍩虹涓庢暟鎹不鐞?
璐熻矗锛?
1. admin-shell
2. org-module
3. permission-module
4. data-module

### 鍓嶇 B锛氱湅鏉夸笌鍙戝竷

璐熻矗锛?
1. dashboard-module
2. publish-module
3. 閮ㄥ垎 common-components

### 鍓嶇 C锛氱敤鎴风

璐熻矗锛?
1. portal-shell
2. 鐢ㄦ埛绔秷璐归〉
3. 瀵煎嚭璁板綍椤?
---

## 7. 妯″潡渚濊禆鍏崇郴

## 7.1 寮轰緷璧栭摼璺?
1. `auth-service -> org-service -> permission-service`
2. `data-service -> dashboard-service`
3. `dashboard-service -> publish-service`
4. `publish-service + permission-service + data-service -> portal-service`
5. `portal-service + permission-service -> export-service`

## 7.2 鍓嶇渚濊禆閾捐矾

1. `admin-shell` 鍏堜簬鎵€鏈夌鐞嗙妯″潡
2. `data-module` 鍏堜簬 `dashboard-module`
3. `dashboard-module` 鍏堜簬 `publish-module`
4. `publish-module` 鍜?`permission-module` 鎵撻€氬悗锛屾墠鑳藉仛鐢ㄦ埛绔湡瀹炴暟鎹仈璋?
---

## 8. 鑱旇皟闃舵鎬荤瓥鐣?
寤鸿鑱旇皟鍒嗕负 6 杞紝涓嶈涓€寮€濮嬪氨鍏ㄩ噺鑱旇皟銆?
### 绗?1 杞細鐧诲綍涓庢潈闄愬３瀛愯仈璋?
鐩爣锛?
1. 鐧诲綍鎴愬姛
2. 鑾峰彇褰撳墠鐢ㄦ埛
3. 鏍规嵁鑿滃崟鏉冮檺娓叉煋绠＄悊绔?鐢ㄦ埛绔鑸?
鎵撻€氳寖鍥达細

1. `/api/common/auth/login`
2. `/api/common/auth/me`
3. `/api/common/auth/menus`

楠屾敹缁撴灉锛?
1. 绠＄悊绔拰鐢ㄦ埛绔兘鑳芥甯歌繘鍏?2. 鏃犳潈闄愭ā鍧椾笉灞曠ず

---

### 绗?2 杞細缁勭粐涓庢潈闄愬熀纭€鑱旇皟

鐩爣锛?
1. 绠＄悊鍛樺彲浠ョ鐞嗛儴闂ㄣ€佺敤鎴枫€佽鑹?2. 鍙互閰嶇疆鍔熻兘鏉冮檺

鎵撻€氳寖鍥达細

1. 閮ㄩ棬鎺ュ彛
2. 鐢ㄦ埛鎺ュ彛
3. 瑙掕壊鎺ュ彛
4. 鍔熻兘鏉冮檺鎺ュ彛

楠屾敹缁撴灉锛?
1. 鐢ㄦ埛鍜岃鑹茬鐞嗗彲鐢?2. 鍔熻兘鏉冮檺鍙樻洿鍚庤彍鍗曞彲鍝嶅簲鍙樺寲

---

### 绗?3 杞細鏁版嵁涓績闂幆鑱旇皟

鐩爣锛?
1. 鍙互鍒涘缓鏁版嵁婧?2. 鍙互鍒涘缓鏁版嵁闆?3. 鍙互鍋氬瓧娈垫槧灏勫拰璁＄畻瀛楁

鎵撻€氳寖鍥达細

1. 鏁版嵁婧愮鐞?2. 鏂囦欢瀵煎叆/鏁版嵁搴撳悓姝?3. 鏁版嵁闆嗙鐞?4. 瀛楁娌荤悊
5. 璁＄畻瀛楁

楠屾敹缁撴灉锛?
1. 绠＄悊鍛樿兘寤虹珛涓€涓畬鏁村彲鐢ㄦ暟鎹泦
2. 瀛楁鏄犲皠鍙湪鍓嶇姝ｇ‘灞曠ず涓轰笟鍔″瓧娈靛悕

---

### 绗?4 杞細鐪嬫澘鎼缓闂幆鑱旇皟

鐩爣锛?
1. 鍙互鍩轰簬鏁版嵁闆嗘惌寤虹湅鏉?2. 鍙互淇濆瓨閰嶇疆銆侀瑙堛€佷繚瀛樼増鏈?
鎵撻€氳寖鍥达細

1. 鐪嬫澘涓诲璞?2. 鐪嬫澘閰嶇疆
3. 鐪嬫澘棰勮
4. 鐗堟湰绠＄悊

楠屾敹缁撴灉锛?
1. 鍓嶇缂栬緫鍣ㄥ彲鍔犺浇瀛楁鏍?2. 缁勪欢閰嶇疆鍙繚瀛?3. 灞曠ず鍨嬫崲鍗曚綅鍙甯稿湪棰勮涓敓鏁?
---

### 绗?5 杞細鍙戝竷涓庢潈闄愯仈璋?
鐩爣锛?
1. 鍙互缁欑湅鏉块厤缃洰褰曘€佸垎绫汇€佸彂甯冭寖鍥?2. 鍙互鍙戝竷銆佷笅绾?3. 鍙互閰嶇疆鐪嬫澘璁块棶鏉冮檺鍜屾暟鎹潈闄?
鎵撻€氳寖鍥达細

1. 鍙戝竷閰嶇疆
2. 鍙戝竷涓婄嚎/涓嬬嚎
3. 鐪嬫澘璁块棶瑙勫垯
4. 琛岀骇鏁版嵁鏉冮檺

楠屾敹缁撴灉锛?
1. 宸插彂甯冪湅鏉胯繘鍏ョ敤鎴风鍙鑼冨洿
2. 涓嶅悓鐢ㄦ埛鐪嬪埌鐨勭湅鏉垮垪琛ㄤ笉鍚?
---

### 绗?6 杞細鐢ㄦ埛绔秷璐归棴鐜仈璋?
鐩爣锛?
1. 鐢ㄦ埛鐪嬪埌鑷繁鐨勭湅鏉?2. 鎵撳紑鐪嬫澘鏃舵暟鎹寜鏉冮檺杩囨护
3. 鍙敹钘忋€佹渶杩戞煡鐪嬨€佸鍑?
鎵撻€氳寖鍥达細

1. 鎴戠殑鐪嬫澘
2. 鐪嬫澘璇︽儏
3. 鐪嬫澘鏁版嵁
4. 鏈€杩戞煡鐪?5. 鏀惰棌
6. 瀵煎嚭

楠屾敹缁撴灉锛?
1. 鍚屼竴鐪嬫澘涓嶅悓鐢ㄦ埛鑳界湅鍒颁笉鍚屾暟鎹?2. 鏃犲鍑烘潈闄愭椂涓嶅彲瀵煎嚭
3. 瀵煎嚭鏃ュ織鑳借褰?
---

## 9. 姣忚疆鑱旇皟鐨勬祴璇曢噸鐐?
## 9.1 绗?1 杞祴璇曢噸鐐?
1. 鐧诲綍鎬佸け鏁堝鐞?2. 鑿滃崟鏉冮檺娓叉煋
3. 绠＄悊绔?鐢ㄦ埛绔矾鐢卞垎娴?
## 9.2 绗?2 杞祴璇曢噸鐐?
1. 瑙掕壊鏉冮檺淇濆瓨鍚庢槸鍚﹀嵆鏃剁敓鏁?2. 鍋滅敤鐢ㄦ埛鏄惁鏃犳硶鐧诲綍
3. 閮ㄩ棬灞傜骇缁撴瀯鏄惁姝ｇ‘

## 9.3 绗?3 杞祴璇曢噸鐐?
1. 鏁版嵁婧愯繛鎺ュけ璐ユ彁绀?2. 瀛楁鏄犲皠淇濆瓨姝ｇ‘鎬?3. 璁＄畻瀛楁鍏紡鏍￠獙
4. 鏁版嵁闆嗛瑙堟暟鎹纭€?
## 9.4 绗?4 杞祴璇曢噸鐐?
1. 鐪嬫澘閰嶇疆淇濆瓨鍜岃鍙栦竴鑷存€?2. 棰勮缁撴灉鍜屼繚瀛樼粨鏋滀竴鑷存€?3. 鏄剧ず鏍煎紡涓嶅奖鍝嶅師濮嬫暟鍊?
## 9.5 绗?5 杞祴璇曢噸鐐?
1. 鍙戝竷鑼冨洿鐢熸晥姝ｇ‘鎬?2. 涓嬬嚎鍚庣敤鎴风闅愯棌鏄惁鍗虫椂
3. 鐪嬫澘鏉冮檺鍜屾暟鎹潈闄愭槸鍚﹀垎灞傜敓鏁?
## 9.6 绗?6 杞祴璇曢噸鐐?
1. 鐢ㄦ埛绔垪琛ㄦ潈闄愭纭€?2. 鐪嬫澘璇︽儏鏉冮檺姝ｇ‘鎬?3. 瀵煎嚭鏉冮檺鍜屽鍑烘棩蹇?4. 鏈€杩戞煡鐪嬩笌鏀惰棌琛屼负

---

## 10. 鍓嶅悗绔苟琛屽紑鍙戝缓璁?
## 10.1 鍙互骞惰鐨勯儴鍒?
### 鍓嶇鍙厛鍋氶潤鎬佸３瀛愮殑閮ㄥ垎

1. 绠＄悊绔鏋?2. 鐢ㄦ埛绔鏋?3. 鍒楄〃椤靛竷灞€
4. 缂栬緫鍣ㄥ竷灞€
5. 閫氱敤寮圭獥鍜岃〃鍗曠粍浠?
### 鍚庣鍙厛鍋氭ā鍨嬪拰鍩虹鎺ュ彛鐨勯儴鍒?
1. 鐧诲綍鍜岀敤鎴蜂俊鎭?2. 閮ㄩ棬/鐢ㄦ埛/瑙掕壊 CRUD
3. 鏁版嵁婧?鏁版嵁闆?CRUD
4. 鐪嬫澘涓昏〃鍜屽彂甯冧富琛?
---

## 10.2 蹇呴』涓茶鎺ㄨ繘鐨勯儴鍒?
1. 瀛楁鏄犲皠瀹屾垚鍓嶏紝涓嶅缓璁繁鍋氬浘琛ㄥ瓧娈电粦瀹?2. 鐪嬫澘閰嶇疆缁撴瀯鏈畾鍓嶏紝涓嶅缓璁寮忓仛缂栬緫鍣ㄤ繚瀛樿仈璋?3. 鍙戝竷瑙勫垯鏈畾鍓嶏紝鐢ㄦ埛绔垪琛ㄥ彧鑳藉仛闈欐€侀〉
4. 鏁版嵁鏉冮檺鏈墦閫氬墠锛岀敤鎴风鏁版嵁鎺ュ彛涓嶈兘楠屾敹

---

## 11. Mock 涓庤仈璋冪瓥鐣ュ缓璁?
## 11.1 鍓嶇 Mock 寤鸿

浼樺厛涓鸿繖浜涙ā鍧楁彁渚?Mock锛?
1. 鐧诲綍鎬佸拰褰撳墠鐢ㄦ埛
2. 鐢ㄦ埛鍒楄〃/瑙掕壊鍒楄〃
3. 鏁版嵁闆嗗瓧娈垫爲
4. 鐪嬫澘閰嶇疆 JSON
5. 鎴戠殑鐪嬫澘鍒楄〃
6. 鐪嬫澘璇︽儏椤电粨鏋?
## 11.2 鍚庣鑱旇皟寤鸿

1. 鍏堟彁渚涙渶灏忓瓧娈靛搷搴旓紝閬垮厤鍓嶇闀挎椂闂寸┖绛?2. 鍏堜繚璇佸璞′富閿€佺姸鎬佸拰鍚嶇О瀛楁绋冲畾
3. 澶嶆潅 JSON 閰嶇疆鍏堝畾缁撴瀯锛屽啀閫愭琛ュ瓧娈?
---

## 12. 椋庨櫓鐐逛笌瑙勯伩寤鸿

## 12.1 鏈€澶ч闄╃偣

1. 鐪嬫澘閰嶇疆 JSON 缁撴瀯鍙嶅鍙樻洿
2. 鏁版嵁鏉冮檺瑙勫垯瀹炵幇杩囨櫄
3. 鍙戝竷鑼冨洿鍜岃闂潈闄愰€昏緫涓嶇粺涓€
4. 瀵煎嚭鎺ュ彛杩囨櫄鑱旇皟

## 12.2 瑙勯伩寤鸿

1. 灏藉揩鍐荤粨鐪嬫澘閰嶇疆 schema
2. 绗?3 杞悗灏卞紑濮嬪仛鏉冮檺瑙勫垯鑱旇皟锛屼笉瑕佹嫋鍒版渶鍚?3. 鍙戝竷瑙勫垯鍜屾潈闄愯鍒欒缁熶竴鍐崇瓥
4. 瀵煎嚭鏉冮檺鍜屽鍑烘棩蹇楀繀椤绘彁鍓嶇撼鍏ョ 6 杞?
---

## 13. 鎺ㄨ崘钀藉湴椤哄簭鎬荤粨

鏈€鎺ㄨ崘鐨勫疄闄呮帹杩涢『搴忔槸锛?
1. 鍏堟惌澹冲瓙
2. 鍏堝仛璐﹀彿鍜屾潈闄愬熀纭€
3. 鍏堝仛鏁版嵁闆嗛棴鐜?4. 鍐嶅仛鐪嬫澘缂栬緫闂幆
5. 鍐嶅仛鍙戝竷鍜屾潈闄愰棴鐜?6. 鏈€鍚庡仛鐢ㄦ埛绔湡瀹炴秷璐归棴鐜?
鐢ㄤ竴鍙ヨ瘽姒傛嫭锛?
`鍏堟妸鈥滃悗鍙拌兘鐢熶骇鈥濆仛閫氾紝鍐嶆妸鈥滃墠鍙拌兘娑堣垂鈥濆仛绋炽€俙

---

## 14. 涓嬩竴姝ュ缓璁?
濡傛灉缁х画寰€椤圭洰绠＄悊鏂瑰悜鎺ㄨ繘锛屽缓璁笅涓€浠芥枃妗ｈˉ锛?
1. 鐮斿彂鎺掓湡涓庝汉鍔涙媶鍒嗗缓璁?2. 鑱旇皟楠屾敹 checklist
3. 鎺ュ彛 OpenAPI 鑽夋


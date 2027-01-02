// The Traditional Chinese of the pages, by their English (ui/i18n.mjs). Wording follows PokéCal's zh-TW catalog:
// set = 配置, spread = 分配, the game's own words for stats, statuses and field effects.
// Names of Pokémon, moves, items, abilities, types and natures are not here: they come from PokéCal's catalogs.

export const MESSAGES = {
  // both pages
  'Skip to content': '跳到主要內容', Tracker: '對戰紀錄', 'Tracker pages': '對戰紀錄頁面', Language: '語言', Import: '匯入', Battle: '對戰',
  'Battle · PokéCal Tracker': '對戰 · PokéCal 對戰紀錄', '{title} · Battle · PokéCal Tracker': '{title} · 對戰 · PokéCal 對戰紀錄',
  Cancel: '取消', Delete: '刪除', 'Turn {n}': '第 {n} 回合', 'T{n}': 'T{n}', 'Stopping…': '正在停止…', 'Waiting for a picture': '正在等待畫面',
  'Is only the game in the box?': '框內是否只有遊戲畫面？', 'Reading {title}': '正在讀取{title}',

  // Import: the three sources
  From: '開始', To: '結束', end: '結尾',
  'Live capture': '即時擷取', Source: '來源', 'Looking for devices…': '正在尋找裝置…', 'No capture device found': '找不到擷取裝置', 'Start live': '開始擷取', 'Choose what to share…': '選擇要分享的畫面…',
  'A window or screen on this computer': '這台電腦的視窗或螢幕', 'Shared window': '分享的視窗', 'Whole screen': '整個螢幕',
  'Your browser asks which window, tab or screen to share. The picture stays on this computer.': '瀏覽器會詢問要分享哪個視窗、分頁或螢幕。畫面只留在這台電腦上。',
  'Browse…': '選擇檔案…',

  // Import: how a picture is read
  'Game screen': '遊戲畫面', View: '視角', 'Game language': '遊戲語言', Automatic: '自動', 'Choose…': '請選擇…', Gameplay: '玩家畫面', Broadcast: '賽事轉播', English: '英文', 'its first screen': '最初的畫面',
  '{name} (not supported yet)': '{name}（尚未支援）',
  'Looking for the game…': '正在尋找遊戲畫面…', 'The game was found': '已找到遊戲畫面', 'Read as {screen}. Nothing to set.': '以「{screen}」讀取，不需要設定。',
  'Share something else': '改分享其他畫面',
  'The app could not look at the picture, so the box is a guess from its shape, and the lists are as you left them. Drag a corner to fix the box.': '程式無法檢查畫面，所以方框是依畫面形狀推測的，選單則保持原樣。拖曳角落即可修正方框。',
  'No battle is showing yet, so this is a guess. It is checked by itself once a battle shows, here and while live. Drag a corner to fix it now.': '畫面上還沒有對戰，所以這是推測的結果。對戰出現後會自動檢查，在這裡和擷取時都一樣。想現在修正，請拖曳角落。',
  'Top left corner of the game area. Arrow keys move it.': '遊戲範圍的左上角。可用方向鍵移動。', 'Top right corner of the game area. Arrow keys move it.': '遊戲範圍的右上角。可用方向鍵移動。',
  'Bottom left corner of the game area. Arrow keys move it.': '遊戲範圍的左下角。可用方向鍵移動。', 'Bottom right corner of the game area. Arrow keys move it.': '遊戲範圍的右下角。可用方向鍵移動。',

  // Import: work in progress and the turn logs
  Stop: '停止', Live: '即時', 'no battle yet': '尚未開始對戰', 'Open replay': '開啟重播', Replay: '重播',
  '{n} game': '{n} 場', '{n} games': '{n} 場', '{n} turn': '{n} 回合', '{n} turns': '{n} 回合', 'G{n}': '第 {n} 場',
  'partial, ': '不完整，', draw: '平手', won: '勝', lost: '敗', forfeit: '棄權', ended: '已結束', 'no result': '無結果',
  'OCR file {name}': 'OCR 檔 {name}', 'Live capture, {name}': '即時擷取，{name}',
  'Copying the video': '正在複製影片', 'Reading the OCR file': '正在讀取 OCR 檔', Downloading: '正在下載', 'Downloading {title}': '正在下載{title}',
  '{done} of {all} read': '已讀取 {done}，共 {all}', '{done} read': '已讀取 {done}', 'Save as a file': '存成檔案', 'Save {title} as a file': '把 {title} 存成檔案', 'Delete {title}': '刪除{title}', 'Delete "{title}" and its turn log?': '要刪除「{title}」和它的回合紀錄嗎？',
  'Reading failed.': '讀取失敗。', 'Ended early: {why}': '提早結束：{why}', 'No battle found': '找不到對戰',
  '{file}: {why}': '{file}：{why}', 'Copying {file} to the tracker…': '正在把 {file} 複製到對戰紀錄…',
  '{file}: larger than the limit for a dropped file ({size} GB). Paste its path instead: a video read by path is not copied.': '{file}：超過拖放檔案的大小上限（{size} GB）。請改貼上檔案路徑：以路徑讀取的影片不會被複製。',
  'Sharing ended before the capture started.': '擷取開始前分享就結束了。',
  'Nothing was picked to share. If your browser showed no list to pick from, it or this computer does not allow sharing the screen.': '沒有選擇要分享的畫面。如果瀏覽器沒有出現選擇清單，表示瀏覽器或這台電腦不允許分享螢幕。',
  'Your computer does not let the browser record the screen. On a Mac, allow it in System Settings, Privacy & Security, Screen Recording, then try again.': '電腦不允許瀏覽器錄製螢幕。在 Mac 上，請到「系統設定」的「隱私權與安全性」，在「螢幕錄製」中允許，然後再試一次。',

  // Battle: the field
  Game: '場次', 'Game {n}': '第 {n} 場', Field: '場面', Video: '影片', Panel: '面板', Playback: '播放控制', Turns: '回合',
  'Their side': '對手', 'Your side': '我方', 'Before turn 1': '第 1 回合前', Start: '開始', Bench: '後備', 'Their {name}': '對手 {name}',
  'Trick Room': '戲法空間', Rain: '下雨', 'Harsh sunlight': '大晴天', '{what} started': '{what}開始了', '{what} ended': '{what}結束了', 'No weather or field effects': '沒有天氣或場地效果',
  '{n} turns left': '剩 {n} 回合', '{n} turn left': '剩 {n} 回合', '{n}+ turns left': '至少剩 {n} 回合', '{n}+ turn left': '至少剩 {n} 回合', Sandstorm: '沙暴', Snow: '下雪',
  'Grassy Terrain': '青草場地', 'Electric Terrain': '電氣場地', 'Psychic Terrain': '精神場地', 'Misty Terrain': '薄霧場地',
  SLP: '睡眠', BRN: '灼傷', PAR: '麻痺', FRZ: '冰凍', PSN: '中毒', TOX: '劇毒', Fainted: '倒下', fainted: '倒下',
  HP: 'HP', Atk: '攻擊', Def: '防禦', SpA: '特攻', SpD: '特防', Spe: '速度', Acc: '命中', Eva: '閃避',
  'Sp. Atk': '特攻', 'Sp. Def': '特防', Speed: '速度', accuracy: '命中率', evasion: '閃避率',
  'super effective': '效果絕佳', resisted: '效果不好', 'no effect': '沒有效果', 'critical hit': '擊中要害', 'new value not read': '新數值未讀到',

  // Battle: the steps (ui/replay-text.mjs)
  Steps: '步驟', Edit: '編輯', edited: '已修正', 'Turn {n} begins': '第 {n} 回合開始', 'Opposing {name}': '對手的{name}', '{who} used {move}': '{who}使出{move}', 'not read': '未讀到', 'HP not read': '未讀到 HP',
  '{hp} → not read': '{hp} → 未讀到', 'HP changed, not read': 'HP 有變化，未讀到', ' ({why})': '（{why}）', ', super effective': '，效果絕佳', ', resisted': '，效果不好', ', no effect': '，沒有效果', ', critical hit': '，擊中要害',
  '{who} fainted': '{who}倒下', 'sent out {name}': '派出{name}', 'Opposing sent out {name}': '對手派出{name}', '{who} Mega Evolved into {form}': '{who}超級進化為{form}', '{who}: {what} revealed': '{who}：發現{what}',
  Draw: '平手', 'You won': '你贏了', 'You lost': '你輸了', 'A side forfeited': '有一方棄權', 'Game over': '對戰結束',
  sleep: '睡眠', burn: '灼傷', paralysis: '麻痺', freeze: '冰凍', poison: '中毒', 'bad poison': '劇毒',
  weather: '天氣', terrain: '場地', item: '道具', ability: '特性', status: '異常狀態', hazard: '入場陷阱', recoil: '反作用力', healing: '回復', confusion: '混亂', 'Leech Seed': '寄生種子', binding: '束縛', curse: '詛咒', unknown: '原因不明',
  rain: '下雨', sun: '大晴天', sand: '沙暴', snow: '下雪',

  // Battle: playback
  Play: '播放', Pause: '暫停', 'Back to the start': '回到開頭', 'Step back': '上一步', 'Step forward': '下一步', 'Back to live': '回到即時', 'Playback speed': '播放速度',
  'Undo all corrections': '復原所有修正', 'Undo every correction and bring back the turn log as it was first read?': '要復原所有修正，回到最初讀取的回合紀錄嗎？',
  'This turn log has no events to replay.': '這份回合紀錄沒有可重播的內容。', 'This game has no events to replay.': '這一場沒有可重播的內容。',
 
  'This video is still being read. Check Import for its progress.': '這部影片還在讀取。請到「匯入」查看進度。', 'Reading this source failed.': '讀取這個來源失敗。', 'No battle was read.': '沒有讀到對戰。',

  // Battle: your team
  'Your team': '我的隊伍', 'Copy paste': '複製隊伍', 'Could not copy: the browser did not allow it.': '無法複製：瀏覽器不允許。',
  'From the in-game team sheet': '來自遊戲內的隊伍畫面', 'From the open team sheet': '來自公開隊伍表', 'From team preview': '來自隊伍預覽', '{n} of {all} exact': '{all} 隻中有 {n} 隻準確',
  'from team preview, not on the sheet': '來自隊伍預覽，不在隊伍畫面上', Exact: '準確', 'Stat points not read': '未讀到能力點數', 'Stat points assumed ({why})': '能力點數為推測（{why}）',
  // Battle: your team while a capture waits for a game. 能力 and 狀態 are the tabs' names in the game.
  'Open your team menu': '打開隊伍選單', 'Show {a} and {b}, a second each.': '「{a}」和「{b}」各顯示一秒。', 'Open the {tab} tab': '打開「{tab}」分頁', 'Show the {tab} tab again': '再顯示一次「{tab}」分頁',
  'Items and moves are not read yet.': '還沒有讀到道具和招式。', 'Stat points are not read yet.': '還沒有讀到能力點數。',
  'Optional. Without it the review has no stat points for your sets.': '可略過。略過的話，檢討時沒有我方的能力點數。', 'Optional. Without it the review has no items or moves for your sets.': '可略過。略過的話，檢討時沒有我方的道具和招式。', 'Optional. Without it the team below stays.': '可略過。略過的話，沿用下方的隊伍。',
  'Optional. Without it the review guesses that part.': '可略過。略過的話，檢討時這部分只能推測。',
  'One Pokémon was not read.': '有一隻寶可夢沒有讀到。', '{name}’s set was not read whole.': '{name}的配置沒有讀完整。', '{name}’s item was not read.': '沒有讀到{name}的道具。', '{name}’s ability was not read.': '沒有讀到{name}的特性。',
  'Not every move of {name} was read.': '{name}的招式沒有全部讀到。', '{name}’s nature was not read.': '沒有讀到{name}的性格。', '{name}’s stat points were not read.': '沒有讀到{name}的能力點數。', '{n} sets were not read whole.': '有 {n} 隻的配置沒有讀完整。',
  'Team read': '隊伍已讀取', 'Queue when you like.': '可以開始配對了。', 'Team updated': '隊伍已更新', '{n} set changed. Queue when you like.': '{n} 隻的配置有變動。可以開始配對了。', '{n} sets changed. Queue when you like.': '{n} 隻的配置有變動。可以開始配對了。',
  'Same team kept': '沿用同一隊', 'Changed it? Open the team menu again.': '換過隊伍嗎？請再打開一次隊伍選單。',
  'Read {time}': '{time} 讀取', 'Read {time}, before game {n}': '{time} 讀取，第 {n} 場之前', 'Pokémon not read': '未讀到寶可夢', 'nature not read': '未讀到性格', 'move not read': '未讀到招式',
  'Waiting for game {n}': '正在等待第 {n} 場', 'Steps start by themselves when the leads are out.': '首發上場後，步驟會自動開始。',
  'item not read': '未讀到道具', 'ability not read': '未讀到特性', 'item and ability not read': '未讀到道具與特性',

  // Battle: a live capture
  LIVE: '即時', Paused: '已暫停', 'Battle continues': '對戰進行中', '{n} s behind': '落後 {n} 秒', 'Stop capture': '停止擷取', 'Stop capture?': '要停止擷取嗎？', 'Keep going': '繼續擷取', 'Game area': '遊戲範圍',
  'No battle yet': '尚未開始對戰', over: '已結束', 'No picture': '沒有畫面', 'Waiting for a picture from {title}…': '正在等待{title}的畫面…', 'Earlier turns have no video': '先前的回合沒有影片',
  'Stopping. The last text is being read.': '正在停止，讀取最後的文字中。', 'Is only the game in the box? Drag a corner to fix it.': '框內是否只有遊戲畫面？拖曳角落即可修正。', Done: '完成',
  'Sharing ended. Your turn log is kept.': '分享已結束。回合紀錄會保留。', 'Share again': '重新分享', Finish: '結束',
  'Nothing read yet. In a battle already? Check the box.': '還沒有讀到內容。已經在對戰了嗎？請檢查方框。', 'Check game area': '檢查遊戲範圍',
  'Waiting for a battle. Queue up, and the steps start by themselves.': '正在等待對戰。開始配對後，步驟會自動出現。', 'Waiting for the next game': '正在等待下一場', 'Choosing moves': '選擇招式中',
  'Steps appear here once a battle starts.': '對戰開始後，步驟會出現在這裡。',
  'The picture reads as {screen}. Reading goes on as that.': '畫面判定為「{screen}」，將以此繼續讀取。', 'The capture ended early: {why}': '擷取提早結束：{why}',

  // Battle: the overlay on a live picture
  'Overlay': '疊加顯示', 'Items': '道具', 'Your hits': '我方傷害', 'Their hits': '對手傷害', 'Fill screen': '全螢幕', 'Exit': '離開', 'Hide {section}': '隱藏{section}', 'Your {name}': '我方{name}', 'On {name}': '對{name}',
  'KO': '擊倒', 'KO {n}%': '擊倒 {n}%', 'Fails': '會失敗', 'not first turn': '非首回合', 'Most used on ladder · not seen yet': '天梯最常用 · 尚未看到', '? = most used on ladder, not seen yet': '? = 天梯最常用，尚未看到', 'Seen in this game': '本場已看到', 'you': '我方', 'overlay|you': '選擇中',

  // Battle: their sets
  'Their sets': '對手配置', Nature: '性格', any: '任意', 'raised by nature': '因性格提升', 'lowered by nature': '因性格降低', seen: '已看到', listed: '常見',
  '{fits} of {total} sets fit': '{total} 組中 {fits} 組符合', 'None of {total} listed sets fit': '{total} 組常見配置都不符合', 'Not narrowed · all {n} set fit': '尚未縮小 · {n} 組都符合', 'Not narrowed · all {n} sets fit': '尚未縮小 · {n} 組都符合',
  'Auto · from the readings': '自動 · 依讀數判斷', 'Form of {name}': '{name}的型態',
  'Spread unknown': '分配未知', usage: '使用率', '{n} listed set': '{n} 組常見配置', '{n} listed sets': '{n} 組常見配置', 'ladder usage only: nothing read yet': '僅為天梯使用率：尚未讀到線索', 'Most used spreads': '最常用的分配', 'ladder usage': '天梯使用率', 'Checking their sets…': '正在分析對手配置…', 'After turn {n}': '第 {n} 回合後', 'After turn {n} of game {g}': '第 {g} 場第 {n} 回合後', 'new': '有更新', '% = chance, by ladder usage and how often each hit rolls the damage seen': '% = 機率，依天梯使用率與每次傷害擲出該數值的頻率計算',
  'No opposing Pokémon was read in this game.': '這一場沒有讀到對手的寶可夢。', 'Change your team': '更換我的隊伍', 'Your stat points are needed': '需要你的能力點數', 'Check their sets': '分析對手配置',
  'Paste your team (PokéCal or Showdown)': '貼上你的隊伍（PokéCal 或 Showdown）', 'Waiting for your team': '等待你的隊伍',
  'Damage and Speed are worked out from your own sets. Not known: {names}.': '傷害與速度是依你自己的配置計算的。尚缺：{names}。',
  'Damage and Speed are worked out from your own sets. A set pasted here replaces the one of the same Pokémon.': '傷害與速度是依你自己的配置計算的。在這裡貼上的配置會取代同一隻寶可夢原本的配置。',
  'Next time, open your team’s two tabs in the game while recording and this is filled in for you.': '下次錄影時，在遊戲中打開隊伍的兩個分頁，這裡就會自動填好。',
  unsure: '不確定', only: '唯一', 'listed one': '常見配置', '+{n} more': '另有 {n} 種', 'Fewer spreads ▴': '收起分配 ▴', '{n} more spread ▾': '另有 {n} 種分配 ▾', '{n} more spreads ▾': '另有 {n} 種分配 ▾',
  'Spreads nobody lists could not all be checked': '無法檢查所有不常見的分配', 'Only a spread nobody lists fits': '只有不常見的分配才符合', 'No legal spread fits: a reading may be wrong, or its ability is not the usual one': '沒有合法的分配符合：可能有數值讀錯，或特性不是常見的那一種',
  'Any legal spread': '所有合法分配', 'only with an unread crit': '須有未讀到的擊中要害', 'natures nobody lists': '不常見的性格', 'chance of the nature': '性格機率', '+{n} rarer nature': '另有 {n} 種少見性格', '+{n} rarer natures': '另有 {n} 種少見性格',
  '{n} reading not used here': '有 {n} 筆讀取未用於此處', '{n} readings not used here': '有 {n} 筆讀取未用於此處', '{some} of {n} reading narrowed it': '{n} 筆讀取中有 {some} 筆縮小了範圍', '{some} of {n} readings narrowed it': '{n} 筆讀取中有 {some} 筆縮小了範圍',
  'sets that fit': '符合的配置', 'of {total}': '共 {total}', Damage: '傷害', Item: '道具', 'HP unsure, not counted': 'HP 不確定，未計入', 'HP reading unsure': 'HP 讀取不確定',

  // Battle: a broadcast's two players
  Sets: '配置', 'Near side': '近側', 'Far side': '遠側', '{side}: {name}': '{side}：{name}', 'reading|G{n}': 'G{n}',
  'Pasted set': '貼上的配置', 'All {n} set fit': '{n} 組都符合', 'All {n} sets fit': '{n} 組都符合', '% = chance, by ladder usage': '% = 機率，依天梯使用率計算', 'games {first}–{last} together': '第 {first} 至 {last} 場一起計算',
  'No Pokémon was read in this game.': '這一場沒有讀到寶可夢。', 'disagrees with another reading': '與另一筆讀取矛盾', 'not counted': '未計入',

  // Battle: corrections (ui/public/edit.js, the fields of ui/log-edit.mjs)
  'No time': '無時間', 'this one': '這一步', Save: '儲存', Add: '新增', Back: '返回', 'New step after {time}': '在 {time} 之後新增步驟', 'Kind of step': '步驟種類',
  'Add a step after': '在後面新增步驟', 'Start a new game here': '從這裡開始新的一場', 'Join with previous game': '與前一場合併', 'Delete this step from the turn log?': '要從回合紀錄刪除這一步嗎？',
  'Start a new game at this step? Everything from here on moves to the new game.': '要從這一步開始新的一場嗎？之後的內容都會移到新的一場。', 'Join this game with the one before it?': '要把這一場與前一場合併嗎？',
  'Lead sent out': '首發', 'Choose screen': '選擇畫面', Move: '招式', 'HP change': 'HP 變化', Faint: '倒下', Switch: '替換', 'Mega Evolution': '超級進化', 'Item or ability': '道具或特性', 'Stat change': '能力變化', 'Game end': '對戰結束',
  'Could not move': '無法行動', 'Roll of chance': '機率判定', Reason: '原因', 'What was rolled': '判定內容', Hits: '擊中次數', Failed: '失敗',
  Flinched: '畏縮', 'Hit count': '擊中次數', 'Protect after a Protect': '連續守住',
  '{who} flinched': '{who}畏縮了', "{who} is paralysed and can't move": '{who}因麻痺而無法行動', '{who} is fast asleep': '{who}正在睡覺', '{who} is frozen solid': '{who}被凍住了', '{who} could not move': '{who}無法行動',
  flinched: '畏縮了', "is paralysed and can't move": '因麻痺而無法行動', 'is fast asleep': '正在睡覺', 'is frozen solid': '被凍住了', 'could not move': '無法行動',
  '{who} is confused': '{who}正在混亂中', 'is confused': '正在混亂中', '{who} hit {n} times': '{who}擊中了 {n} 次', 'hit {n} times': '擊中了 {n} 次',
  "{who}'s {what} worked": '{who}的{what}發動了', '{what} worked': '{what}發動了',
  '{who} protected itself': '{who}守住了自己', 'protected itself': '守住了自己', '{who} failed to protect itself': '{who}沒能守住自己', 'failed to protect itself': '沒能守住自己',
  Condition: '狀態', 'Which one': '哪一種', 'Starts (off: ends)': '開始（未勾選：結束）', 'Weather or field': '天氣或場地', Gravity: '重力', Tailwind: '順風', Screen: '牆', Reflect: '反射壁', 'Light Screen': '光牆', 'Aurora Veil': '極光幕',
  Side: '哪一方', Slot: '位置', Pokémon: '寶可夢', Turn: '回合', 'Line-up': '場上寶可夢', Targets: '目標', Unit: '單位', Cause: '原因', Effect: '效果', 'Critical hit': '擊中要害', Out: '收回', In: '派出', 'Mega form': '超級進化形態', Ability: '特性', 'Stat changes': '能力變化', Winner: '獲勝方', Forfeit: '棄權',
  'edit|From': '變化前', 'edit|To': '變化後',
  Yours: '我方', Theirs: '對手', Left: '左', Right: '右', '%': '%', Points: '點數', 'Super effective': '效果絕佳', Resisted: '效果不好', Immune: '沒有效果', 'No effect': '沒有效果',
  Weather: '天氣', Terrain: '場地', Status: '異常狀態', Hazard: '入場陷阱', Recoil: '反作用力', Healing: '回復', Confusion: '混亂', Binding: '束縛', Curse: '詛咒',
  Asleep: '睡眠', Burned: '灼傷', Paralysed: '麻痺', Frozen: '冰凍', Poisoned: '中毒', 'Badly poisoned': '劇毒', 'No status': '無異常狀態', Mega: '超級進化', 'Not seen': '未看到', None: '無', 'Not known': '未知',
  'Your left': '我方左側', 'Your right': '我方右側', 'Their left': '對手左側', 'Their right': '對手右側', '{place} ({name})': '{place}（{name}）', '82% or 120/202': '82% 或 120/202',

  // Battle: the line above the field, the grouped step list, the game's summary
  'Not known: {names}.': '尚未得知：{names}。', 'Paste team': '貼上隊伍',
  against: '對上', 'Step back (Left arrow)': '上一步（左方向鍵）', 'Step forward (Right arrow)': '下一步（右方向鍵）', '{what} (Space)': '{what}（空白鍵）',
  'Draw after {n} turn': '{n} 回合後平手', 'Draw after {n} turns': '{n} 回合後平手', '{name} won in {n} turn': '{name}在 {n} 回合獲勝', '{name} won in {n} turns': '{name}在 {n} 回合獲勝',
  'You won in {n} turn': '你在 {n} 回合獲勝', 'You won in {n} turns': '你在 {n} 回合獲勝', 'You lost in {n} turn': '你在 {n} 回合落敗', 'You lost in {n} turns': '你在 {n} 回合落敗',
  'Forfeit after {n} turn': '{n} 回合後有一方棄權', 'Forfeit after {n} turns': '{n} 回合後有一方棄權', 'No result, {n} turn read': '沒有結果，讀到 {n} 回合', 'No result, {n} turns read': '沒有結果，讀到 {n} 回合',
  'to {hp}': '剩 {hp}', 'no damage': '沒有傷害', 'no change': '沒有變化', '{file}: neither a video nor a saved turn log or OCR file.': '{file}：不是影片，也不是存好的回合紀錄或 OCR 檔。', '{hp} left': '剩 {hp}', '{change} ({left})': '{change}（{left}）',
  'used {move} on {target}': '對{target}使出{move}', 'used {move}': '使出{move}', 'came in for {name}': '上場，換下{name}', 'came in': '上場', 'as {name}': '扮成{name}', 'lost its illusion': '的幻覺解除了', 'folded|lost its illusion': '幻覺解除', 'Mega Evolved into {form}': '超級進化為{form}',
  'holds {what}': '攜帶{what}', 'has {what}': '的特性是{what}', '{who}’s {move} hit {target}': '{who}的{move}擊中{target}',

  // Import: one place for every source, and battles named by who played
  'Add a battle': '新增對戰', 'Add a battle · PokéCal Tracker': '新增對戰 · PokéCal 對戰紀錄', Battles: '對戰', 'No battles yet.': '還沒有對戰。',
  'Drop a video, a turn log or an OCR file here, or paste a path or a YouTube link': '把影片、回合紀錄或 OCR 檔拖到這裡，或貼上路徑或 YouTube 連結', Read: '讀取',
  'YouTube link: only this part is downloaded with yt-dlp, read, then deleted.': 'YouTube 連結：只用 yt-dlp 下載這一段，讀完就刪除。',
  'Reading:': '讀取方式：', 'chosen by hand': '手動選擇', '(game screen, view and language)': '（遊戲畫面、視角和語言）', Change: '變更', 'Back to automatic': '改回自動',
  'Reads a window, a screen or a capture device while you play. You pick which next.': '在你對戰時讀取視窗、螢幕或擷取裝置。下一步再選要讀哪一個。',
  // The website (web/import-page.mjs), which reads no videos and has no capture devices.
  'Have a battle saved from this site or the desktop app?': '有從本站或桌面版應用程式存下的對戰嗎？', 'Open the file': '開啟檔案', 'or drop it here.': '或直接拖到這裡。',
  'Reads a window, a tab or a screen you share while you play. You pick which next.': '在你對戰時讀取你分享的視窗、分頁或螢幕。下一步再選要讀哪一個。',
  'Video files, YouTube links and OBS need the desktop app.': '影片檔、YouTube 連結和 OBS 需要使用桌面版應用程式。',
  'Battles are kept in this browser, on this device. Nothing is uploaded.': '對戰只存在這個瀏覽器、這台裝置上，不會上傳到任何地方。',
  'Beta. Works best in Chrome on a computer. Safari and Firefox are untested.': '測試版。建議在電腦上使用 Chrome 瀏覽器，Safari 和 Firefox 尚未測試。',
  // the Battles list by game
  'Opponent or Pokémon': '對手或寶可夢', 'Search the battles': '搜尋對戰', Result: '結果', 'Any result': '所有結果', Won: '勝', Lost: '敗', Draw: '平手', 'No result': '無結果',
  Team: '隊伍', 'Any team': '所有隊伍', Time: '時間', 'Any time': '所有時間', Today: '今天', 'Last 7 days': '最近 7 天', 'Last 30 days': '最近 30 天', Starred: '已加星號', Star: '加上星號', 'Remove the star': '移除星號',
  'Correct the name': '修正名稱', 'Correct your name': '修正你的名稱', 'Correct the name of {name}': '修正 {name} 的名稱', 'Your name': '你的名稱', 'Their name': '對手的名稱',
  'Star {title}': '為 {title} 加上星號', 'Remove the star from {title}': '移除 {title} 的星號', 'Name not read': '未讀到名稱', '{name}, not picked': '{name}，未出場', '{won} won, {lost} lost': '{won} 勝 {lost} 敗',
  '{kept} of {all} games': '{all} 場中的 {kept} 場', 'No game fits.': '沒有符合的對戰。', 'Delete "{title}" and all {n} of its games?': '要刪除「{title}」和其中全部 {n} 場對戰嗎？',

  // Totals
  Totals: '統計', 'Totals · PokéCal Tracker': '統計 · PokéCal 對戰紀錄', Games: '場數', 'Won, {won}–{lost}': '勝率，{won} 勝 {lost} 敗', 'Knock-outs, yours – theirs': '擊倒數，我方 – 對手',
  'Knock-outs': '擊倒', 'Damage dealt a game': '每場造成的傷害', 'Damage dealt': '造成傷害', 'Damage taken': '受到傷害', 'Turns a game': '每場回合數', 'Won–Lost': '勝–敗', 'Last played': '最近對戰',
  'Your teams': '你的隊伍', 'Team not read': '未讀到隊伍', 'Games with no team read': '未讀到隊伍的對戰', 'Every game': '所有對戰', 'All teams': '所有隊伍', 'Open {name}': '開啟{name}',
  'Most knock-outs': '擊倒最多', 'Most damage a game': '每場傷害最高', 'Most picked': '最常出場', You: '我方', Them: '對手', 'About {title}': '關於「{title}」',
  Luck: '運氣', 'Critical hits': '擊中要害', 'Missed moves': '招式未命中', 'Side effects triggered': '追加效果發動', '{n} expected': '預期 {n}',
  'of {n} hit': '/ {n} 次命中', 'of {n} hits': '/ {n} 次命中', 'of {n} move': '/ {n} 次招式', 'of {n} moves': '/ {n} 次招式', 'of {n} chance': '/ {n} 次機會', 'of {n} chances': '/ {n} 次機會',
  'How often each happened, against how often the game’s rules say it should at each move. A miss goes by the move’s accuracy with the accuracy and evasion stages, Gravity, the weather and the abilities and items that are known. A critical hit goes by its stage, once in 24 hits to begin with. A side effect goes by its chance, where it can come. Green is luckier than expected by one or more, red unluckier.': '各項實際發生的次數，對照依遊戲規則在每次出招當下所預期的次數：未命中依招式的命中率，並計入命中率與閃避率的能力變化、重力、天氣，以及已知的特性和道具；擊中要害依要害等級，起初為每 24 次命中 1 次；追加效果依其發動機率，且只計可能發動的情況。綠色表示比預期幸運 1 次以上，紅色表示比預期不幸 1 次以上。',
  '{n} of these {of} chances was worked out without knowing an ability or an item that could change it.': '這 {of} 次機會中，有 {n} 次是在不知道可能影響機率的特性或道具下算出的。',
  '{n} of these {of} chances were worked out without knowing an ability or an item that could change them.': '這 {of} 次機會中，有 {n} 次是在不知道可能影響機率的特性或道具下算出的。',
  'Every Pokémon of theirs that fainted is one of yours, whatever made it faint, and the other way round.': '對手每有一隻寶可夢倒下，不論原因，都算我方的一次擊倒；反之亦然。',
  'Added up over every Pokémon you hit, in % of that Pokémon’s own HP. Each of theirs has 100%, so one game can pass 100%.': '對你打中的每隻寶可夢造成的傷害加總，以該寶可夢自身 HP 的百分比計算。對手每隻寶可夢各有 100%，所以一場對戰可以超過 100%。',
  'Added up over every Pokémon it hit, in % of that Pokémon’s own HP. Each of theirs has 100%, so one game can pass 100%.': '對它打中的每隻寶可夢造成的傷害加總，以該寶可夢自身 HP 的百分比計算。對手每隻寶可夢各有 100%，所以一場對戰可以超過 100%。',
  'Here: for each game it was picked in.': '此處為它每場出場的平均。',
  'The HP it lost for each game it was picked in, where its HP was read. Healing is not taken off, so it can pass 100%.': '它每場出場平均失去的 HP，只計算有讀到 HP 的部分。回復量不會扣除，所以可以超過 100%。',
  'How many of this team’s games it was brought to.': '這支隊伍的對戰中，它被選上場的場數。',
  'Side effects of its moves that came, such as a lowered stat, a status or a flinch, for moves whose chance is below 100%, and a status its ability gave a Pokémon that touched it.': '它的招式實際發動的追加效果，例如降低能力、異常狀態或畏縮，只計算發動機率低於 100% 的招式；也包含它的特性讓接觸它的寶可夢陷入的異常狀態。',
  'Couldn’t move': '無法行動', 'Other rolls': '其他判定',
  'A flinch counts as a side effect of the move that caused it, and a status from a contact ability that is known (Static, Flame Body, Poison Point, Effect Spore, Poison Touch) as one of its side. Couldn’t move is how often a Pokémon lost its move to full paralysis (1 in 8), a second turn asleep (2 in 3), a freeze that held (3 in 4, on each of two turns) or hitting itself in confusion (33%): fewer is luckier. Other rolls are the hits of a move that hits two to five times (3.1 of 5 expected), a Quick Claw (1 in 5 each turn), a Focus Band (1 in 10) and a Protect straight after a Protect (1 in 3, then 1 in 9). Battles captured before this version do not carry the marks for flinches, Couldn’t move and Other rolls, and count none there.': '畏縮算作造成它的招式的追加效果；已知的接觸類特性（靜電、火焰之軀、毒刺、孢子、毒手）造成的異常狀態，算作特性持有方的追加效果。「無法行動」是寶可夢因完全麻痺（8 分之 1）、睡眠的第二回合（3 分之 2）、持續冰凍（前兩回合各 4 分之 3）或混亂中攻擊自己（33%）而失去行動的次數：越少越幸運。「其他判定」包含連續攻擊 2 至 5 次的招式的擊中次數（5 次中預期 3.1 次）、先制之爪（每回合 5 分之 1）、氣勢頭帶（10 分之 1），以及緊接在守住之後的守住（3 分之 1，再來是 9 分之 1）。這個版本之前擷取的對戰沒有畏縮、無法行動和其他判定的記號，這幾項在那些對戰中不會計入。',
  'What one hit took from one Pokémon on average, in % of its HP, over the hits whose damage was read.': '每次命中平均對一隻寶可夢造成的傷害，以其 HP 的百分比計算，只計算有讀到傷害的命中。',
  Picked: '出場', Led: '首發', 'Turns on field': '在場回合', Crits: '要害', Missed: '未命中', Effects: '追加效果', '{n} of {all}': '{n} / {all}', 'of {n}': '/ {n}', Used: '使用', 'Damage a hit': '每次命中傷害',
  Moves: '招式', 'Moves used': '使用的招式', 'No move read': '未讀到招式', Against: '對手', When: '時間', 'You picked': '你的出場', 'Open the game against {name}': '開啟與 {name} 的對戰',
  'Picked {n} of {all}': '{all} 場中出場 {n} 場', 'led {n}': '首發 {n} 場', '{name}: choose another team': '{name}：選擇其他隊伍', 'How the team is shown': '隊伍的顯示方式', Table: '表格', Cards: '卡片',
  'Against {name}': '對戰 {name}', 'Open the battle': '開啟對戰', 'Pokémon left': '剩餘寶可夢', '{n} with no result': '{n} 場無結果',
  vs: '對', Open: '開啟', 'Unknown player': '未知玩家', Follow: '觀看', '{n} player': '{n} 位玩家', '{n} players': '{n} 位玩家',
};

// What the server writes (ui/*.mjs), with its values already filled in when it reaches the page. A place can say what
// stands in it, which is then translated too: see `words` in ui/i18n.mjs.
export const TOLD = {
  'The tracker app answered {n}.': '對戰紀錄程式回應了 {n}。', 'Something went wrong in the tracker app; the terminal has the details.': '對戰紀錄程式發生錯誤，詳情請看終端機。',
  'The Battle page could not be opened ({n}).': '無法開啟對戰頁面（{n}）。', 'The window could not be shared: {why:any}': '無法分享視窗：{why}',
  'Whole screen {n:number}': '整個螢幕 {n}',
  // The website (web/app.mjs, web/web.js).
  'The website reads saved turn logs and OCR files, and a window you share. A video file or a YouTube link needs the desktop app.': '網站可以讀取存好的回合紀錄和 OCR 檔，以及你分享的視窗。影片檔或 YouTube 連結需要使用桌面版應用程式。',
  'The tracker could not start in this browser.': '對戰紀錄程式無法在這個瀏覽器啟動。',
  'The change could not be kept in this browser: its storage is full. Delete battles you no longer need or free space on this device, then try again.': '這項變更無法存在這個瀏覽器：儲存空間已滿。請刪除不需要的對戰，或釋出這台裝置的空間，然後再試一次。',
  'The change could not be kept in this browser ({why}). Load the page again, then try again.': '這項變更無法存在這個瀏覽器（{why}）。請重新載入頁面，然後再試一次。',
  'The tracker could not open its storage in this browser ({why}). Allow this site to keep data, then load the page again.': '對戰紀錄程式無法在這個瀏覽器開啟儲存空間（{why}）。請允許這個網站儲存資料，然後重新載入頁面。',

  // imports
  'There is no screen called "{name}". The reader knows: {names}.': '沒有名為「{name}」的畫面。可讀取的有：{names}。', 'No such turn log.': '找不到這份回合紀錄。', 'The file is too large.': '檔案太大。', 'The file is empty.': '檔案是空的。',
  'This is neither a turn log nor an OCR file: its lines have no "type" and no "regions".': '這不是回合紀錄，也不是 OCR 檔：內容沒有「type」也沒有「regions」。',
  'This file has no "match" or "turn" lines, so there is nothing to replay.': '這個檔案沒有「match」或「turn」的內容，沒有可重播的對戰。',
  'Line {n:number} is not JSON, so this is not a turn log or an OCR file.': '第 {n} 行不是 JSON，所以這不是回合紀錄或 OCR 檔。', 'Line {n:number} is not a JSON object, so this is not a turn log or an OCR file.': '第 {n} 行不是 JSON 物件，所以這不是回合紀錄或 OCR 檔。',
  'No file at {path:any}.': '{path} 沒有檔案。', 'That is not a YouTube video link.': '這不是 YouTube 影片連結。', 'Give times as 90, 1:30 or 1:02:03.': '時間請寫成 90、1:30 或 1:02:03。', 'The end time has to be after the start time.': '結束時間必須晚於開始時間。',
  'The upload stopped: {why:any}': '上傳中斷：{why}', 'Cancelled.': '已取消。',
  "A player's name goes on one side of a game of this battle, as text of at most {n:number} characters.": '玩家名稱要加在這場對戰某一局的其中一方，且必須是文字，最多 {n} 個字元。',
  'This game has no line that starts it, so there is nowhere to keep a name.': '這一局沒有開頭的那一行，所以沒有地方可以記下名稱。',
  'A star goes on a game of this battle, on or off.': '星號只能加在這場對戰的某一局上，設為開或關。',
  'A name is text of at most {n:number} characters.': '名稱必須是文字，最多 {n} 個字元。',
  'This video is larger than the limit for a dropped file ({size}). Paste its path instead: a video read by path is not copied.': '這部影片超過拖放檔案的大小上限（{size}）。請改貼上檔案路徑：以路徑讀取的影片不會被複製。',
  'This part of the video is larger than the limit for a dropped video ({size}). Choose a shorter From–To.': '這段影片超過拖放影片的大小上限（{size}）。請縮短開始到結束的範圍。',
  'The download stopped making progress for {n:number} s, so it was stopped. Try again.': '下載有 {n} 秒沒有進展，已經停止。請再試一次。', 'yt-dlp downloaded nothing.': 'yt-dlp 沒有下載到任何內容。', 'A live stream can be read once it has ended.': '直播要結束後才能讀取。', 'yt-dlp could not start: {why:any}': '無法啟動 yt-dlp：{why}', 'yt-dlp stopped with code {code}.': 'yt-dlp 已停止，代碼 {code}。',
  'yt-dlp is not installed. Install it ({how}) and try again.': '尚未安裝 yt-dlp。請安裝（{how}）後再試一次。',
  'The parser could not read this OCR file: {why:told}': '無法解析這個 OCR 檔：{why}', 'it stopped with code {code}.': '程式已停止，代碼 {code}。',
  'The reader stopped with code {code}.': '讀取程式已停止，代碼 {code}。', 'The live reader stopped with code {code}.': '即時讀取程式已停止，代碼 {code}。', 'The terminal running the app shows its last output.': '執行程式的終端機會顯示它最後的輸出。',
  'The package {name} is not installed. Run "npm install" in the tracker\'s folder, then start the app again.': '尚未安裝套件 {name}。請在對戰紀錄的資料夾執行「npm install」，再重新啟動程式。',

  // live captures
  'ffmpeg is not installed, or not on the PATH. The README says how to install it.': '尚未安裝 ffmpeg，或它不在 PATH 中。安裝方式請看 README。', 'The capture devices could not be listed: {why:any}': '無法列出擷取裝置：{why}',
  'That source is not connected any more. Pick another one.': '這個來源已經中斷連接。請選擇其他來源。', 'Pick what to capture first.': '請先選擇要擷取的來源。', 'A live capture is already running. Stop it before starting another.': '已有即時擷取正在進行。請先停止它再開始新的擷取。',
  'This live capture is not running any more.': '這個即時擷取已經結束。', 'The picture could not be looked at: {why:any}': '無法檢查畫面：{why}',
  'This capture has turns read as {now:screen}, so it goes on as that. To read {next:screen}, stop the capture and start a new one.': '這次擷取已有以「{now}」讀取的回合，所以會繼續以此讀取。若要讀取「{next}」，請停止擷取並重新開始。',
  'no picture came from the shared window for {n:number} minutes': '分享的視窗有 {n} 分鐘沒有畫面', 'Stopped before any battle text was read.': '在讀到對戰文字前就停止了。', 'Stopped before the capture showed a picture.': '在擷取到畫面前就停止了。', 'Stopped before it finished.': '在完成前就停止了。',

  // why a video or a capture shows no battle
  'No battle text was read.': '沒有讀到對戰文字。', 'A move-choice screen was found, but no battle could be read from it.': '找到了選擇招式的畫面，但無法從中讀出對戰。', 'Text was read, but no move-choice screen was found.': '讀到了文字，但沒有找到選擇招式的畫面。',
  "If this was a battle, the box may not have matched the game's edges.": '如果當時正在對戰，方框可能沒有對準遊戲畫面的邊緣。',
  'It was read as {screen:screen}, as asked.': '依你的選擇以「{screen}」讀取。', 'It was read as {screen:screen}, picked from the shape of the picture.': '依畫面形狀判斷，以「{screen}」讀取。',
  'If the video shows another screen or language, read it again as {screens:screens}.': '如果影片是其他畫面或語言，請改以{screens}重新讀取。', 'If the capture shows another screen or language, start it again as {screens:screens}.': '如果擷取的是其他畫面或語言，請改以{screens}重新開始。',

  // corrections
  'No English name is known for {name}. Pick it from the list, or type it in English.': '找不到「{name}」的英文名稱。請從清單選擇，或輸入英文名稱。',
  'This turn log is not finished yet.': '這份回合紀錄尚未完成。', 'This turn log has changed since the page loaded it. Reload the page and try again.': '頁面載入後，這份回合紀錄已有變更。請重新載入頁面再試一次。', 'This turn log has no corrections to undo.': '這份回合紀錄沒有可復原的修正。',
  '{field:label}: needs a number.': '{field}：需要數字。', '{field:label}: needs a whole number.': '{field}：需要整數。', '{field:label}: needs a number from {min:number} to {max:number}.': '{field}：需要 {min} 到 {max} 之間的數字。', '{field:label}: needs a number of {min:number} or more.': '{field}：需要 {min} 以上的數字。',
  '{field:label}: HP needs a percentage from 0 to 100, or current and maximum points.': '{field}：HP 需要 0 到 100 的百分比，或目前與最大的點數。', '{field:label}: is either on or off.': '{field}：只能是開或關。', '{field:label}: cannot be empty.': '{field}：不能空白。',
  '{field:label}: needs a name.': '{field}：需要名稱。', '{field:label}: needs one of {list}.': '{field}：必須是 {list} 其中之一。', '{field:label}: needs any of {list}.': '{field}：只能是 {list}。',
  '{field:label}: needs stages from -6 to +6 for Atk, Def, SpA, SpD, Spe, accuracy or evasion.': '{field}：攻擊、防禦、特攻、特防、速度、命中率或閃避率需要 -6 到 +6 的階級。',
  '{field:label}: needs both sides.': '{field}：需要雙方的資料。', '{field:label}: needs at least one Pokémon on the field.': '{field}：場上至少需要一隻寶可夢。', '{field:label}: {place} needs a Pokémon name.': '{field}：{place} 需要寶可夢名稱。',
  '{field:label}: {place} has a status the log does not know.': '{field}：{place} 的異常狀態不在紀錄支援的範圍內。', '{field:label}: {place}: Mega is either on or off.': '{field}：{place} 的超級進化只能是開或關。',
  'Nothing was changed.': '沒有任何變更。', 'Item or ability: give one of the two.': '道具或特性：請填寫其中一個。', 'There is no step at that place in the log any more.': '紀錄中的這個位置已經沒有步驟。',
  'The line that starts a game cannot be changed here.': '一場對戰的開頭不能在這裡修改。', 'The line that starts a game cannot be deleted. Use "Join with previous game" instead.': '一場對戰的開頭不能刪除。請改用「與前一場合併」。', 'A game is not added as a step. Use "Start a new game here" instead.': '一場對戰不能當成步驟新增。請改用「從這裡開始新的一場」。',
  'A game already starts here.': '這裡已經是一場的開頭。', 'This is the first game, so there is no game before it to join with.': '這是第一場，前面沒有可合併的對戰。',

  // the review
  'The review could not be worked out: {why:any}': '無法分析配置：{why}',
  'There is no such game in this turn log.': '這份回合紀錄沒有這一場。', 'That is not a form this Pokémon can be.': '這隻寶可夢沒有這個型態。', 'No set with stat points was found.': '找不到含能力點數的配置。', 'Paste the team as PokéCal or Showdown exports it, with its "SPs:" lines.': '請貼上 PokéCal 或 Showdown 匯出的隊伍，需包含「SPs:」的內容。',
  'Your {name:pokemon}: paste gives {hp:number} HP but the game showed {shown:number}': '你的{name}：貼上的配置算出 {hp} HP，但遊戲顯示 {shown}',
  'Moved before your {name:pokemon}': '比我方{name}先行動', 'Moved after your {name:pokemon}': '比我方{name}後行動', 'Moved before your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}先行動', 'Moved after your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}後行動',
  'Mega Evolved before your {name:pokemon}': '比我方{name}先超級進化', 'Mega Evolved after your {name:pokemon}': '比我方{name}後超級進化', 'Mega Evolved before your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}先超級進化', 'Mega Evolved after your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}後超級進化',
  'Healed by Grassy Terrain before your {name:pokemon}': '比我方{name}先受到青草場地回復', 'Healed by Grassy Terrain after your {name:pokemon}': '比我方{name}後受到青草場地回復', 'Healed by Grassy Terrain before your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}先受到青草場地回復', 'Healed by Grassy Terrain after your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}後受到青草場地回復',
  'Healed by Leftovers before your {name:pokemon}': '比我方{name}先以吃剩的東西回復', 'Healed by Leftovers before your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}先以吃剩的東西回復', 'Healed by Leftovers after your {name:pokemon}': '比我方{name}後以吃剩的東西回復', 'Healed by Leftovers after your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}後以吃剩的東西回復',
  'Hurt by the sandstorm before your {name:pokemon}': '比我方{name}先受到沙暴傷害', 'Hurt by the sandstorm before your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}先受到沙暴傷害', 'Hurt by the sandstorm after your {name:pokemon}': '比我方{name}後受到沙暴傷害', 'Hurt by the sandstorm after your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}後受到沙暴傷害',
  'Hurt by its burn before your {name:pokemon}': '比我方{name}先受到灼傷傷害', 'Hurt by its burn before your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}先受到灼傷傷害', 'Hurt by its burn after your {name:pokemon}': '比我方{name}後受到灼傷傷害', 'Hurt by its burn after your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}後受到灼傷傷害',
  'Hurt by poison before your {name:pokemon}': '比我方{name}先受到中毒傷害', 'Hurt by poison before your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}先受到中毒傷害', 'Hurt by poison after your {name:pokemon}': '比我方{name}後受到中毒傷害', 'Hurt by poison after your {name:pokemon} in Trick Room': '在戲法空間中比我方{name}後受到中毒傷害',
  'Used {moves:moves} without leaving': '沒有離場就使出{moves}', 'Used {move:move}, a status move': '使出變化招式{move}',
  'Dealt damage with {move:move} and lost no HP': '以{move}造成傷害，自身 HP 沒有減少', 'Left at {n:number}% by {move:move} and gained no HP': '被{move}打到剩 {n}%，HP 沒有回復',
  'Took {move:move} from your {name:pokemon}, a contact move that cost it no HP': '受到我方{name}的接觸招式{move}，我方 HP 沒有減少',
  'Its weather lasted {n:number} turns': '它帶來的天氣持續了 {n} 回合', 'Its terrain lasted {n:number} turns': '它帶來的場地持續了 {n} 回合', 'Its screen lasted {n:number} turns': '它架起的牆持續了 {n} 回合',
  '{move:move} knocked out your {name:pokemon}': '{move}擊倒我方{name}', '{move:move} knocked out your {name:pokemon} (critical hit)': '{move}擊倒我方{name}（擊中要害）',
  '{move:move} did {n:number} HP to your {name:pokemon}': '{move}對我方{name}造成 {n} HP 傷害', '{move:move} did {n:number} HP to your {name:pokemon} (critical hit)': '{move}對我方{name}造成 {n} HP 傷害（擊中要害）',
  'Knocked out by {move:move} from your {name:pokemon}': '被我方{name}的{move}擊倒', 'Knocked out by {move:move} from your {name:pokemon} (critical hit)': '被我方{name}的{move}擊倒（擊中要害）', 'Knocked out by {move:move}': '被{move}擊倒', 'Knocked out by {move:move} (critical hit)': '被{move}擊倒（擊中要害）',
  'Took {n:number}% from {move:move} of your {name:pokemon}': '受到我方{name}的{move}，損失 {n}%', 'Took {n:number}% from {move:move} of your {name:pokemon} (critical hit)': '受到我方{name}的{move}，損失 {n}%（擊中要害）', 'Took {n:number}% from {move:move}': '受到{move}，損失 {n}%', 'Took {n:number}% from {move:move} (critical hit)': '受到{move}，損失 {n}%（擊中要害）',

  // the review of a broadcast, where neither side is yours
  'Moved before {name:pokemon}': '比{name}先行動', 'Moved after {name:pokemon}': '比{name}後行動', 'Moved before {name:pokemon} in Trick Room': '在戲法空間中比{name}先行動', 'Moved after {name:pokemon} in Trick Room': '在戲法空間中比{name}後行動',
  'Mega Evolved before {name:pokemon}': '比{name}先超級進化', 'Mega Evolved after {name:pokemon}': '比{name}後超級進化', 'Mega Evolved before {name:pokemon} in Trick Room': '在戲法空間中比{name}先超級進化', 'Mega Evolved after {name:pokemon} in Trick Room': '在戲法空間中比{name}後超級進化',
  'Healed by Grassy Terrain before {name:pokemon}': '比{name}先受到青草場地回復', 'Healed by Grassy Terrain after {name:pokemon}': '比{name}後受到青草場地回復', 'Healed by Grassy Terrain before {name:pokemon} in Trick Room': '在戲法空間中比{name}先受到青草場地回復', 'Healed by Grassy Terrain after {name:pokemon} in Trick Room': '在戲法空間中比{name}後受到青草場地回復',
  'Healed by Leftovers before {name:pokemon}': '比{name}先以吃剩的東西回復', 'Healed by Leftovers before {name:pokemon} in Trick Room': '在戲法空間中比{name}先以吃剩的東西回復', 'Healed by Leftovers after {name:pokemon}': '比{name}後以吃剩的東西回復', 'Healed by Leftovers after {name:pokemon} in Trick Room': '在戲法空間中比{name}後以吃剩的東西回復',
  'Hurt by the sandstorm before {name:pokemon}': '比{name}先受到沙暴傷害', 'Hurt by the sandstorm before {name:pokemon} in Trick Room': '在戲法空間中比{name}先受到沙暴傷害', 'Hurt by the sandstorm after {name:pokemon}': '比{name}後受到沙暴傷害', 'Hurt by the sandstorm after {name:pokemon} in Trick Room': '在戲法空間中比{name}後受到沙暴傷害',
  'Hurt by its burn before {name:pokemon}': '比{name}先受到灼傷傷害', 'Hurt by its burn before {name:pokemon} in Trick Room': '在戲法空間中比{name}先受到灼傷傷害', 'Hurt by its burn after {name:pokemon}': '比{name}後受到灼傷傷害', 'Hurt by its burn after {name:pokemon} in Trick Room': '在戲法空間中比{name}後受到灼傷傷害',
  'Hurt by poison before {name:pokemon}': '比{name}先受到中毒傷害', 'Hurt by poison before {name:pokemon} in Trick Room': '在戲法空間中比{name}先受到中毒傷害', 'Hurt by poison after {name:pokemon}': '比{name}後受到中毒傷害', 'Hurt by poison after {name:pokemon} in Trick Room': '在戲法空間中比{name}後受到中毒傷害',
  '{move:move} knocked out {name:pokemon} from {n:number}%': '{move}擊倒剩下 {n}% 的{name}', '{move:move} knocked out {name:pokemon} from {n:number}% (critical hit)': '{move}擊倒剩下 {n}% 的{name}（擊中要害）',
  '{move:move} did {n:number}% to {name:pokemon}': '{move}對{name}造成 {n}% 傷害', '{move:move} did {n:number}% to {name:pokemon} (critical hit)': '{move}對{name}造成 {n}% 傷害（擊中要害）',
  'Knocked out from {n:number}% by {name:pokemon}’s {move:move}': '剩下 {n}% 時被{name}的{move}擊倒', 'Knocked out from {n:number}% by {name:pokemon}’s {move:move} (critical hit)': '剩下 {n}% 時被{name}的{move}擊倒（擊中要害）',
  'Took {n:number}% from {name:pokemon}’s {move:move}': '受到{name}的{move}，損失 {n}%', 'Took {n:number}% from {name:pokemon}’s {move:move} (critical hit)': '受到{name}的{move}，損失 {n}%（擊中要害）',

  // what the parser notes for a step no message told (parse.mjs)
  'not on the next choose screen; {line:any}': '不在下一個選擇畫面上；{line}', 'choose-screen diff': '由選擇畫面的差異推得', 'choose-screen diff after {move:move}': '由{move}之後選擇畫面的差異推得', 'no result line after {move:move}': '{move}之後沒有讀到結果訊息', 'HP plate after {move:move}': '讀自{move}之後的 HP 欄', 'HP plate': '讀自 HP 欄',
};

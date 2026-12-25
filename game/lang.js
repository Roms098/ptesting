// Languages. The game is written in English; this file turns what is on the screen into the player's language.
// One line per text: English | Chinese | Russian | Japanese. {n} stands for a number, {s} for any words (names are translated too);
// in the translations {0}, {1}… put them back in any order. Rows without a line stay English.
(function (root) {
  'use strict';
  const TEXT = `
What scares you fights for you.|你害怕的东西，为你而战。|Твои страхи сражаются за тебя.|こわいものが味方になる。
Your name|你的名字|Ваше имя|なまえ
Play|开始|Играть|プレイ
vs {s}|对战 {0}|против: {0}|VS {0}
Continue match|继续对战|Продолжить бой|バトルを続ける
Collect your reward|领取奖励|Забрать награду|報酬を受け取る
Dreadlings|怪物|Монстры|モンスター
All|全部|Все|すべて
Packs|卡包|Наборы|パック
Ladder|天梯|Лестница|ラダー
Multiplayer|多人对战|Мультиплеер|マルチプレイ
Missions|任务|Задания|ミッション
Pillow Post|枕边来信|Почта на подушке|まくら便り
Play over days|慢慢对战几天|Бой на несколько дней|数日かけて対戦
Take your turn, send it off, and your rival answers when they wake.|走完一回合就寄出，对手醒来后再回信。|Сделайте ход, отправьте его, и соперник ответит, когда проснётся.|自分の番を終えて送ろう。相手は起きたら返事をくれる。
New battle|新对战|Новый бой|新しいバトル
Start {n} battles|开始{0}场对战|Начать боёв: {0}|{0}つのバトルを始める
Next battle|下一场对战|Следующий бой|次のバトル
You can close the game.|你可以关闭游戏。|Игру можно закрыть.|ゲームを閉じても大丈夫です。
Your letters are in the post box|你的信都已投入信箱|Письма в почтовом ящике|手紙をポストに入れました
Skip|跳过|Пропустить|スキップ
Watch the last turn again|重看上一回合|Посмотреть последний ход ещё раз|前のターンをもう一度見る
While you were away|你不在的时候|Пока вас не было|留守のあいだに
Last turn|上一回合|Прошлый ход|前のターン
{s}'s last turn|{0}的上一回合|Прошлый ход: {0}|{0}の前のターン
Waiting for {s} to answer|等待{0}回信|{0}: ждём ответа|{0}の返事を待っています
Looking in the post box…|正在查看信箱…|Смотрим в почтовый ящик…|郵便受けを見ています…
Can't reach the post box. Close this and try again.|无法连接信箱，请关闭后重试。|Почта недоступна. Закройте и попробуйте снова.|郵便受けにつながりません。閉じてもう一度お試しください。
Pillow Post opens in the published game on Builda. It sends your turns to other players there.|枕边来信在Builda的正式版中开放，会把你的回合寄给其他玩家。|«Почта на подушке» работает в опубликованной игре на Builda: там ходы уходят другим игрокам.|まくら便りはBuildaの公開版で遊べます。あなたの番がほかのプレイヤーに届きます。
{s}, turn {n}|{0}，第{1}回合|{0}, ход {1}|{0}、{1}ターン目
The battle is over|对战结束|Бой окончен|バトル終了
Waiting for their answer|等待对方回信|Ждём ответа|返事を待っています
Closes in {n} d {n} h|{0}天{1}小时后关闭|Закроется через {0} д {1} ч|あと{0}日{1}時間
Closes in {n} h|{0}小时后关闭|Закроется через {0} ч|あと{0}時間
Closes in {n} min|{0}分钟后关闭|Закроется через {0} мин|あと{0}分
Result|结果|Итог|結果
Look|查看|Смотреть|見る
Looking for a rival|正在寻找对手|Ищем соперника|相手を探しています
No battles yet. Start one: you play a turn, close the game, and come back when your rival has answered. Each player has 2 days for a turn.|还没有对战。开始一场吧：走一回合，关闭游戏，等对手回信后再来。每回合有2天时间。|Боёв пока нет. Начните: сделайте ход, закройте игру и вернитесь, когда соперник ответит. На ход даётся 2 дня.|まだバトルがありません。始めてみよう。自分の番を終えたらゲームを閉じて、返事が来たら戻ってくるだけ。1ターンの期限は2日です。
Update the game|请更新游戏|Обновите игру|ゲームを更新してください
Pillow Post needs the newest version of Dreadlings.|枕边来信需要最新版本的游戏。|Для «Почты на подушке» нужна последняя версия игры.|まくら便りには最新バージョンが必要です。
Your letter is in the post box|你的信已投入信箱|Письмо в почтовом ящике|手紙をポストに入れました
The next player who opens Pillow Post gets it and plays first. A red number on Pillow Post tells you when it is your turn.|下一位打开枕边来信的玩家会收到它并先出招。轮到你时，“枕边来信”上会出现红色数字。|Его получит следующий, кто откроет «Почту на подушке», и сделает первый ход. Красная цифра на «Почте на подушке» покажет, что ваш черёд.|次に開いたプレイヤーが受け取り、先に動きます。あなたの番になると「まくら便り」に赤い数字が出ます。
The next players who open Pillow Post get them and play first. A red number on Pillow Post tells you when it is your turn.|接下来打开枕边来信的玩家会收到它们并先出招。轮到你时，“枕边来信”上会出现红色数字。|Их получат следующие, кто откроет «Почту на подушке», и сделают первый ход. Красная цифра на «Почте на подушке» покажет, когда ваш ход.|次にまくら便りを開いたプレイヤーたちに届き、相手が先に動きます。あなたの番になると、まくら便りに赤い数字が出ます。
This letter can't be read|无法读取这封信|Письмо не читается|この手紙は読めません
It was written with another version of the game. Update Dreadlings and open it again.|它来自另一个版本的游戏。请更新后再打开。|Оно написано в другой версии игры. Обновите игру и откройте снова.|別のバージョンで書かれています。更新してから開いてください。
{s} plays first|{0}先出招|Первый ход: {0}|{0}が先に動きます
You get your turn as soon as they send theirs.|对方寄出后就轮到你。|Ваш ход настанет, как только придёт их письмо.|相手が送ると、あなたの番になります。
Your turn was not sent|你的回合没有寄出|Ход не отправлен|送信できませんでした
It is kept on this device. Check your connection and try again.|它已保存在本设备上。请检查网络后重试。|Он сохранён на этом устройстве. Проверьте связь и попробуйте снова.|この端末に保存されています。通信を確認してもう一度お試しください。
Later|稍后|Позже|あとで
Too late|太晚了|Слишком поздно|間に合いませんでした
This battle was already closed.|这场对战已经关闭。|Этот бой уже закрыт.|このバトルはすでに終了しています。
Your turn is sent|你的回合已寄出|Ход отправлен|送信しました
{s} has 2 days to answer. You can close the game now.|{0}有2天时间回信。现在可以关闭游戏了。|{0}: 2 дня на ответ. Игру можно закрыть.|{0}の期限は2日です。ゲームを閉じても大丈夫です。
They did not answer for 2 days.|对方2天没有回信。|Соперник не ответил за 2 дня.|相手が2日間返事をしませんでした。
You did not answer for 2 days.|你2天没有回信。|Вы не ответили за 2 дня.|2日間返事をしませんでした。
No answer for 2 days|2天没有回信|Нет ответа 2 дня|2日間返事なし
Your moves are kept. You can leave now and finish your turn later.|你的操作已保存。可以先离开，稍后再走完这一回合。|Ваши ходы сохранены. Можно выйти и закончить позже.|ここまでの動きは保存されます。あとで続きから遊べます。
Give up this battle?|放弃这场对战？|Сдаться в этом бою?|このバトルをあきらめますか？
Your rival wins it.|对手将获胜。|Победит соперник.|相手の勝ちになります。
Leave|离开|Выйти|やめる
Next|下一步|Далее|次へ
Tutorial|教程|Обучение|チュートリアル
Tutorials|教程|Обучение|チュートリアル
Reward collected|奖励已领取|Награда получена|ごほうび受け取り済み
{n} coins|{0}金币|Монет: {0}|{0}コイン
Your reward: {n} coins|你的奖励：{0}金币|Награда: {0} монет|ごほうび：{0}コイン
You can play it again any time from Missions.|随时可以在“任务”里再玩。|Его можно пройти снова в «Заданиях».|「ミッション」からいつでも遊べます。
Tutorial {n} done!|教程{0}完成！|Обучение {0} пройдено!|チュートリアル{0}クリア！
Your reward: {s}|你的奖励：{0}|Награда: {0}|ごほうび：{0}
Open pack|打开卡包|Открыть набор|パックを開ける
Next tutorial|下一个教程|Следующий урок|次のチュートリアル
Tutorial 1: Summon and fight|教程1：召唤与战斗|Урок 1: призыв и бой|チュートリアル1：召喚とたたかい
Tutorial 2: Range and skills|教程2：射程与技能|Урок 2: дальность и навыки|チュートリアル2：射程とスキル
Tutorial 3: Gaps and lava|教程3：空位与熔岩|Урок 3: ячейки и лава|チュートリアル3：パズルと溶岩
This is the enemy's dream shard. Break it and you win.|这是敌人的水晶。打碎它你就赢了。|Это кристалл снов врага. Разбейте его, и вы победите.|これは敵のドリームクリスタル。こわせば勝ちです。
Tap Odd Sock to summon it. The number is its price in puzzle pieces.|点单只袜召唤它。数字是所需的拼图块。|Нажмите на карту Носка. Число: цена в кусочках пазла.|このカードをタップして召喚。数字は必要なピースの数です。
Tap the glowing mouse hole. Odd Sock climbs out of it.|点发光的老鼠洞，它会从里面爬出来。|Нажмите на светящуюся норку. Монстр вылезет из неё.|光るネズミ穴をタップ。そこから出てきます。
Now tap Odd Sock to pick it.|现在点它，选中它。|Теперь нажмите на монстра, чтобы выбрать его.|今度はそのモンスターをタップして選びます。
Tap the blue hex to walk there. Every creature has 2 actions a turn.|点蓝色格子走过去。每个怪物每回合有2次行动。|Нажмите на синюю клетку. У каждого монстра 2 действия за ход.|青いマスをタップして移動。1ターンに2回行動できます。
Use the second action to stop on the puzzle gap. It hurts the enemy shard and brings you extra pieces.|用第二次行动停在拼图空位上：伤害敌方水晶，还能多得拼图块。|Вторым действием встаньте на ячейку пазла: это ранит кристалл врага и даёт вам кусочки.|2回目の行動でパズルの穴へ。敵のクリスタルを傷つけ、ピースも増えます。
Both actions are used. Tap End turn.|两次行动都用完了。点“结束回合”。|Оба действия потрачены. Нажмите «Конец хода».|2回とも使いました。「ターン終了」をタップ。
An enemy came close! Tap Odd Sock.|敌人靠近了！点你的怪物。|Враг подошёл! Нажмите на своего монстра.|敵が来た！自分のモンスターをタップ。
Tap the red enemy to attack it.|点红色敌人攻击它。|Нажмите на красного врага, чтобы ударить.|赤い敵をタップして攻撃。
Hit it once more with the second action.|用第二次行动再打一下。|Ударьте ещё раз вторым действием.|2回目の行動でもう一度攻撃。
Beaten! Tap End turn.|打败了！点“结束回合”。|Побеждён! Нажмите «Конец хода».|倒した！「ターン終了」をタップ。
The way is free. Tap Odd Sock.|路通了。点你的怪物。|Путь свободен. Нажмите на своего монстра.|道が開いた。自分のモンスターをタップ。
Tap the red shard. Odd Sock walks up to it and strikes.|点红色水晶。它会走过去攻击。|Нажмите на красный кристалл. Монстр подойдёт и ударит.|赤いクリスタルをタップ。近づいて攻撃します。
Peeper has Range 3: it hits enemies 3 hexes away. Tap Peeper.|偷窥眼射程为3，能打到3格外的敌人。点它。|У Глазуна дальность 3: он бьёт через 3 клетки. Нажмите на него.|のぞき目は射程3。3マス先に届きます。タップしよう。
Tap the enemy. It can't hit back from there.|点敌人。它从那里打不到你。|Нажмите на врага. Оттуда он не достанет.|敵をタップ。あそこからは反撃できません。
Hoovermaw pushes what it hits. Tap Hoovermaw.|吸尘大口会推开它击中的敌人。点它。|Пылесос толкает того, кого бьёт. Нажмите на него.|すいこみ口は当てた敵を押します。タップしよう。
There is an abyss behind this enemy. Push it in!|这个敌人身后是深渊。把它推下去！|За этим врагом бездна. Столкните его!|この敵の後ろは奈落。落としてしまおう！
Gone for good, whatever its health. Now tap Kite Wyrm to summon it.|不管生命多少，它都回不来了。现在点风筝龙召唤它。|Пропал навсегда при любом здоровье. Теперь призовите змея: нажмите на карту.|体力に関係なく消えました。次はこのカードをタップして召喚。
Tap the glowing mouse hole.|点发光的老鼠洞。|Нажмите на светящуюся норку.|光るネズミ穴をタップ。
Kite Wyrm has a strong skill. Tap it.|风筝龙有强力技能。点它。|У змея сильный навык. Нажмите на него.|このモンスターには強いスキルがあります。タップしよう。
Here you choose between Attack and Skill. Tap Skill.|在这里选择攻击或技能。点“技能”。|Здесь выбирают атаку или навык. Нажмите «Навык».|ここで攻撃かスキルを選びます。「スキル」をタップ。
Tap the enemy to breathe fire. The hex under it burns too.|点敌人喷火。它脚下的格子也会燃烧。|Нажмите на врага, чтобы дохнуть огнём. Клетка под ним тоже загорится.|敵をタップして火を吹こう。足元のマスも燃えます。
The skill rests now. The number over Kite Wyrm counts the turns. Tap End turn.|技能在冷却，头上的数字是剩余回合。点“结束回合”。|Навык отдыхает: число над змеем показывает ходы. Нажмите «Конец хода».|スキルは休み中。頭の上の数字が残りターンです。「ターン終了」をタップ。
While the skill rests, a normal attack still works. Tap Kite Wyrm.|冷却时仍可普通攻击。点风筝龙。|Пока навык отдыхает, обычная атака работает. Нажмите на змея.|休み中でも普通の攻撃はできます。モンスターをタップ。
Finish the last enemy. A rival with no creatures left loses!|消灭最后一个敌人。没有怪物的一方会输！|Добейте последнего врага. Кто остался без монстров, проиграл!|最後の敵を倒そう。モンスターがいなくなった相手は負けです！
Lava burns whoever stops on it or starts a turn there: 100 damage. Walk around it.|停在熔岩上或在上面开始回合会受到100伤害。绕开它。|Лава жжёт того, кто на ней встал или начал ход: 100 урона. Обходите её.|溶岩に止まるか、そこでターンを始めると100ダメージ。よけて進もう。
The enemy holds one puzzle gap. Take one too. Tap Odd Sock.|敌人占了一个空位。你也占一个。点单只袜。|Враг держит одну ячейку. Займите и вы. Нажмите на Носка.|敵は穴を1つ取っています。こちらも取ろう。かたっぽ靴下をタップ。
Stop on the gap.|停在空位上。|Встаньте на ячейку пазла.|パズルの穴に止まろう。
Now it is 1 against 1, so no shard is hurt. Take the lead! Tap Brolly.|现在1比1，双方水晶都不受伤。去领先吧！点雨伞怪。|Сейчас 1:1, кристаллы целы. Выходите вперёд! Нажмите на Зонтик.|今は1対1なのでダメージなし。リードしよう！ブロリーをタップ。
Brolly flies over lava and furniture. Land on the second gap.|雨伞怪能飞过熔岩和家具。落在第二个空位上。|Зонтик летает над лавой и мебелью. Сядьте на вторую ячейку.|ブロリーは溶岩や家具の上を飛べます。2つ目の穴に降りよう。
You lead 2 to 1, and the enemy shard is hurt. It is hurt again every turn while you lead. Tap End turn.|你2比1领先，敌方水晶受伤。领先时每回合都会再受伤。点“结束回合”。|Счёт 2:1, кристалл врага ранен. Пока вы впереди, это повторится каждый ход. Нажмите «Конец хода».|2対1でリード。敵のクリスタルにダメージ。リード中は毎ターン続きます。「ターン終了」をタップ。
Every gap also brings an extra puzzle piece each turn. Summon Mothilda.|每个空位每回合还多给一块拼图。召唤蛾尔达。|Каждая ячейка даёт ещё один кусочек за ход. Призовите Мотильду.|穴1つにつき毎ターン、ピースが1つ増えます。モスティルダを召喚しよう。
Tap Mothilda.|点蛾尔达。|Нажмите на Мотильду.|モスティルダをタップ。
Fly to the third gap for an even bigger lead.|飞到第三个空位，领先更多。|Летите на третью ячейку, чтобы оторваться.|3つ目の穴へ飛んで、もっとリードしよう。
Tap End turn and watch the shard. Your lead breaks it.|点“结束回合”，看着水晶。你的领先会打碎它。|Нажмите «Конец хода» и смотрите на кристалл: ваше преимущество его разобьёт.|「ターン終了」をタップしてクリスタルを見よう。リードがこわします。
Tutorial 4: Build your team|教程4：组建队伍|Урок 4: соберите команду|チュートリアル4：チームを作ろう
These eight creatures are your team. Only they come to your hand in a battle.|这八只怪物是你的队伍。战斗中只有它们会到你手里。|Эти восемь монстров — ваша команда. В бою в руку приходят только они.|この8体があなたのチーム。バトルで手札に来るのはこの8体だけです。
Mix cheap and strong cards. Cheap ones come out early, strong ones win later.|便宜的和强力的卡要搭配。便宜的先上场，强力的后面取胜。|Сочетайте дешёвые и сильные карты: дешёвые выходят рано, сильные побеждают потом.|安いカードと強いカードを混ぜよう。安いカードは序盤、強いカードは後半に活躍します。
Tap a creature that is not in your team yet.|点一只还不在队伍里的怪物。|Нажмите на монстра, которого ещё нет в команде.|まだチームにいないモンスターをタップ。
Tap Put in team.|点“加入队伍”。|Нажмите «В команду».|「チームへ」をタップ。
Now tap the teammate it should replace.|现在点要换下的队员。|Теперь нажмите на того, кого заменить.|入れ替える仲間をタップ。
Your team is ready! Swap creatures any time, or tap Auto team for a good mix.|队伍准备好了！随时可以更换，也可以点“自动组队”。|Команда готова! Меняйте монстров когда угодно или нажмите «Автоподбор».|チーム完成！いつでも入れ替えられます。「おまかせ編成」も使えます。
Rusty v2|锈锈二号|Ржавый v2|ラスティv2
Future Tense|未来怪客|Мистер Завтра|みらいさん
Short circuit|短路|Короткое замыкание|ショート
Sockets that spark|冒火花的插座|Искрящие розетки|火花の出るコンセント
Electrifies machines and anything with a plug: 100 extra damage, and they lose their next turn. Rests 2 turns.|让机器和带插头的怪物触电：额外造成100伤害，并使其失去下一回合。冷却2回合。|Бьёт током машины и всё, что с вилкой: ещё 100 урона, и они пропускают следующий ход. Отдых: 2 хода.|機械やプラグつきの相手を感電させる：追加で100ダメージ、次のターンは動けない。2ターン休む。
Can be electrified.|会触电。|Боится тока.|感電する。
Electrified|触电|Удар током|感電
He was thrown away once. He came back charged.|他被扔掉过一次。回来时，他充满了电。|Однажды его выбросили. Он вернулся заряженным.|一度すてられた。充電して帰ってきた。
He has seen tomorrow. He won't stop grinning about it.|他见过明天，而且一直笑个不停。|Он видел завтра. И всё никак не перестанет улыбаться.|明日を見てきた。ずっとニヤニヤしている。
Peekabox|咬人礼盒|Коробка-кусака|かみつきギフト
Little present|小礼物|Маленький подарок|小さなプレゼント
Rewind|倒带|Перемотка|まきもどし
What comes next|接下来会发生什么|То, что будет дальше|これから起こること
Each turn, turns back time: he gets back half the health he lost since your last turn.|每回合倒转时间：恢复自你上回合以来所失生命的一半。|Каждый ход поворачивает время вспять: возвращает половину здоровья, потерянного с вашего прошлого хода.|毎ターン時間をもどし、前の自分のターンから失った体力の半分を取りもどす。
What is in the box|盒子里的东西|То, что в коробке|箱の中身
Gives you 1 extra puzzle piece every 2 turns.|每2回合额外给你1块拼图。|Каждые 2 хода даёт вам 1 дополнительный кусочек пазла.|2ターンごとにパズルピースを1つ追加でくれる。
Gives you 1 extra puzzle piece every 2 turns. Only in this event.|每2回合额外给你1块拼图。仅限本次活动。|Каждые 2 хода даёт вам 1 дополнительный кусочек пазла. Только в этом событии.|2ターンごとにパズルピースを1つ追加でくれる。このイベント限定。
Nobody remembers putting it under the tree.|没人记得是谁把它放在树下的。|Никто не помнит, кто положил её под ёлку.|ツリーの下に置いた人を、だれも覚えていない。
+1 puzzle piece|+1块拼图|+1 кусочек пазла|パズルピース+1
Next puzzle piece in {n} turns|{0}回合后获得下一块拼图|Следующий кусочек через {0} хода|次のピースまで{0}ターン
Next puzzle piece in {n} turn|{0}回合后获得下一块拼图|Следующий кусочек через {0} ход|次のピースまで{0}ターン
This card needs only coins to level up.|这张卡只需要金币就能升级。|Этой карте для уровня нужны только монеты.|このカードはコインだけでレベルアップできます。
The last reward of the Christmas event.|圣诞活动的最后一份奖励。|Последняя награда рождественского события.|クリスマスイベント最後のごほうびです。
{n} days left|还剩{0}天|Осталось дней: {0}|あと{0}日
{n} day left|还剩{0}天|Остался {0} день|あと{0}日
The event is over. Open your last presents.|活动已结束。请打开剩下的礼物。|Событие закончилось. Откройте последние подарки.|イベントは終了しました。残りのプレゼントを開けましょう。
Win a battle|赢得一场对战|Победа в бою|バトルに勝つ
Beat a real player|击败真人玩家|Победа над игроком|ほかのプレイヤーに勝つ
Lose a battle|输掉一场对战|Поражение в бою|バトルに負ける
points|积分|очков|ポイント
point|积分|очко|ポイント
Last present, {n} points|最后的礼物，{0}积分|Последний подарок, {0} очков|最後のプレゼント：{0}ポイント
Christmas event|圣诞活动|Рождество|クリスマスイベント
Until January 7|到1月7日|До 7 января|1月7日まで
Ranking|排行榜|Рейтинг|ランキング
How to play|玩法说明|Как играть|遊び方
Sound on|声音开|Звук вкл.|音あり
Music off|音乐关|Без музыки|BGMなし
Sound off|声音关|Звук выкл.|音なし
Saving|正在保存|Сохранение|保存中
Loading your save|正在读取存档|Загрузка|読み込み中
Language|语言|Язык|言語
Beat a rival to climb to the next one.|打败对手，挑战下一位。|Победите соперника, чтобы открыть следующего.|ライバルを倒して次へ進もう。
Finish one to get its reward.|完成任务，领取奖励。|Выполните задание и получите награду.|クリアしてごほうびをもらおう。
Win coins in matches. Doubles give copies, which you need to level up.|对战赢取金币。重复的卡变成副本，用来升级。|Монеты дают за бои. Повторы дают копии для повышения уровня.|バトルでコインを獲得。同じカードはコピーになり、強化に使える。
Every battle earns points, up to 20 battles a day.|每场对战都有积分，每天最多20场。|Очки дают за каждый бой, до 20 боёв в день.|バトルごとにポイント獲得（1日20回まで）。
This game needs WebGL, and this browser has it switched off. Try the latest Chrome, Safari or Firefox.|本游戏需要 WebGL，但当前浏览器已将其关闭。请使用最新版 Chrome、Safari 或 Firefox。|Игре нужен WebGL, а в этом браузере он отключён. Попробуйте свежий Chrome, Safari или Firefox.|このゲームにはWebGLが必要です。最新のChrome、Safari、Firefoxをお試しください。
Back to the bedroom|返回卧室|В спальню|寝室にもどる
Battle board|战场|Поле боя|バトル盤
Change your name|修改名字|Изменить имя|なまえを変える
Jump to key cost|跳到对应费用|Перейти к цене|コストへ移動
Match menu|对战菜单|Меню боя|バトルメニュー
Stop looking for an opponent|停止寻找对手|Прекратить поиск|対戦相手さがしをやめる
Test gift: 5000 coins|测试礼物：5000金币|Тестовый подарок: 5000 монет|テスト用：5000コイン
Turn the card over|翻面|Перевернуть карту|カードをめくる
Creatures that cost {n}|费用为 {0} 的怪物|Монстры за {0}|コスト{0}のモンスター
{s}: see the odds|{0}：查看概率|{0}: шансы|{0}：確率を見る
Puzzle pieces to summon|召唤所需拼图块|Цена призыва|召喚に必要なピース
Health|生命|Здоровье|体力
Attack|攻击|Атака|攻撃
Skill|技能|Навык|スキル
Move|移动|Ход|移動
Range|射程|Дальность|射程
Creatures out|场上怪物|Монстров на поле|出ているモンスター
Melee|近战|Вблизи|近接
Range {n}|射程 {0}|Дальн. {0}|射程{0}
Common|普通|Обычная|コモン
Uncommon|少见|Необычная|アンコモン
Rare|稀有|Редкая|レア
Legendary|传说|Легенда|レジェンド
My dreadlings|我的怪物|Мои монстры|マイモンスター
Eight creatures make a team.|八只怪物组成一队。|В команде восемь монстров.|8体で1チーム。
Dark cards are ones you have not found yet.|黑影是你还没得到的卡。|Тёмные карты вы ещё не нашли.|暗いカードは未入手。
Tap the teammate {s} should replace.|点选要被{0}替换的队员。|Кого заменит {0}? Нажмите на карту.|{0}と入れ替えるカードをタップ。
Your team|你的队伍|Ваша команда|チーム
Lv {n}|{0}级|Ур. {0}|Lv {0}
No ability|没有技能|Без навыка|スキルなし
No tricks. Just quick.|没有花招，只是快。|Без фокусов. Просто быстрый.|小細工なし。ただ速い。
Shoots 3 hexes in a clear line.|沿直线射击，射程3格，中间不能有阻挡。|Стреляет на 3 клетки по прямой, если путь свободен.|さえぎるものがなければ、直線3マス先まで撃てる。
A wall with a drill.|带电钻的一堵墙。|Стена с бормашиной.|ドリルを持った壁。
Rushes at a creature up to 3 hexes away in a straight line and hits it. That ends his turn. Rests 2 turns.|沿直线冲向3格以内的怪物并攻击，随后结束他的行动。冷却2回合。|Мчится по прямой к монстру до 3 клеток и бьёт его. На этом его ход окончен. Отдых: 2 хода.|3マス以内の相手へまっすぐ突進して攻撃する。その番の行動は終わる。2ターン休む。
Teddy rush|泰迪冲锋|Плюшевый рывок|テディ突進
Throws its own pins 2 hexes.|把自己的针扔出2格远。|Бросает свои булавки на 2 клетки.|自分の針を2マス先へ投げる。
Wound up tight. Nothing runs faster.|发条上得紧紧的，没有谁比它跑得快。|Заведён до упора. Никто не бегает быстрее.|ネジは全開。だれよりも速い。
Spits 2 hexes in a clear line.|沿直线吐出2格远，中间不能有阻挡。|Плюёт на 2 клетки по прямой, если путь свободен.|さえぎるものがなければ、直線2マス先まで吐く。
Relies on teeth.|全靠牙齿。|Полагается на зубы.|歯だけがたより。
Undead|亡灵|Нежить|アンデッド
Machine|机械|Машина|マシン
Ghost|幽灵|Призрак|ゴースト
Leaves a 60 curse. Weak to poison.|死后诅咒60伤害。怕毒。|Проклятие 60. Боится яда.|呪い60。毒に弱い。
Its curse deals 60 to whoever smashes it. Poison hurts it 1.75 times as much.|诅咒：打碎它的怪物受到60伤害。受到的毒伤害为1.75倍。|Проклятие: 60 урона тому, кто его разобьёт. Яд действует на него в 1,75 раза сильнее.|倒した相手に呪いで60ダメージ。毒のダメージは1.75倍。
Creature|生物|Существо|いきもの
Can't be poisoned.|不会中毒。|Нельзя отравить.|毒が効かない。
No special rules.|没有特殊规则。|Без особых правил.|特別なルールなし。
Get this card to see what it does.|获得这张卡后才能查看能力。|Получите карту, чтобы узнать, что она умеет.|入手すると能力がわかる。
Tap the card to turn it over|点击卡片翻面|Нажмите, чтобы перевернуть|タップでカードをめくる
Beat {s} on the ladder to win this one, or find it in a pack.|在天梯打败{0}即可获得，也可从卡包中抽到。|Дают за победу на лестнице ({0}) или в наборе.|ラダーで{0}に勝つか、パックで入手。
Find this one in a pack.|可从卡包中抽到。|Ищите её в наборах.|パックで入手できる。
Level {n} for|升到{0}级：|Уровень {0} за|Lv{0}へ
Copies: {n} of {n}. Doubles from packs add {n}. Every level needs more copies and coins.|副本：{0}/{1}。卡包抽到重复卡增加{2}份。等级越高，需要越多。|Копии: {0} из {1}. Повтор из набора даёт {2}. С уровнем нужно больше.|コピー：{0}/{1}。パックの重複で+{2}。レベルが上がるほど多く必要。
Health {n} to {n}, attack {n} to {n}|生命 {0}→{1}，攻击 {2}→{3}|Здоровье {0} → {1}, атака {2} → {3}|体力 {0}→{1}、攻撃 {2}→{3}
Fully grown.|已满级。|Максимальный уровень.|最大レベル。
Put in team|加入队伍|В команду|チームへ
In your team|已在队伍中|В команде|チームにいる
Auto team|自动组队|Автоподбор|おまかせ編成
A mix of cheap and strong cards, highest levels first.|低费与强力卡牌搭配，优先选等级高的。|Дешёвые и сильные карты, сначала с высоким уровнем.|低コストと強力なカードの組み合わせ。レベルの高い順。
You already have this team. Get new cards or level some up, then try again.|你已经在用这支队伍了。获得新卡或升级后再试。|Это уже ваша команда. Получите новые карты или улучшите старые и попробуйте снова.|すでにこのチームです。新しいカードやレベルアップのあとで、もう一度試そう。
Use this team|使用这支队伍|Взять эту|このチームにする
Keep mine|保留我的|Оставить мою|今のままにする
Cancel swap|取消替换|Отмена|入れ替え中止
This is your avatar|这是你的头像|Это ваш аватар|アバターに設定中
Use as avatar|设为头像|Сделать аватаром|アバターにする
Crumpled pack|皱巴巴卡包|Мятый набор|しわくちゃパック
Sticky pack|黏糊糊卡包|Липкий набор|べたべたパック
Cursed pack|诅咒卡包|Проклятый набор|呪いのパック
Burning pack|燃烧卡包|Горящий набор|もえるパック
The first one always holds a Legendary.|第一包必有传说卡。|В первом всегда есть легендарная карта.|最初の1つには必ずレジェンド。
One card, a bit squashed.|一张卡，有点压扁了。|Одна карта, слегка помятая.|カード1枚、ちょっとつぶれ気味。
Do not ask what the stain is.|别问那是什么污渍。|Не спрашивайте, что это за пятно.|シミの正体は聞かないで。
The last card is always Rare or better.|最后一张必定稀有或更好。|Последняя карта: редкая или лучше.|最後の1枚はレア以上。
{n} card|{0}张卡|Карт: {0}|カード{0}枚
{n} cards|{0}张卡|Карт: {0}|カード{0}枚
{s}, {n} card|{0}，{1}张卡|{0}, карт: {1}|{0}、{1}枚
{s}, {n} cards|{0}，{1}张卡|{0}, карт: {1}|{0}、{1}枚
First one: {s} or better|首包：{0}或更好|Первый: {0}+|初回：{0}以上
First one: {s}|首包必得：{0}|Первый: {0}|初回：{0}
New!|新卡！|Новая!|NEW!
+{n} copies|+{0} 副本|Копий: +{0}|コピー+{0}
Fully grown: {n} coins|已满级：{0}金币|Максимум: {0} монет|最大Lv：{0}コイン
Another for {n}|再开一包 {0}|Ещё один за {0}|もう1つ {0}
Keep them|收下|Забрать|受け取る
What is your name?|你叫什么名字？|Как вас зовут?|なまえは？
Shown over your side in battles|对战时显示在你这边|Видно в бою на вашей стороне|バトル中に表示されます
You|你|Вы|あなた
Start|开始|Начать|スタート
Save|保存|Сохранить|保存
Daily present|每日礼物|Подарок дня|デイリープレゼント
Welcome! {n} coins are already yours. Spend them on packs.|欢迎！已送你{0}金币，去开卡包吧。|Привет! У вас уже {0} монет. Потратьте их на наборы.|ようこそ！{0}コインをプレゼント。パックを開けよう。
Day {n}|第{0}天|День {0}|{0}日目
Pack|卡包|Набор|パック
Collect|领取|Забрать|受け取る
Done|完成|Готово|達成
Open|打开|Открыть|開ける
Today|今日|Сегодня|今日
New ones in {n} hour|{0}小时后刷新|Новые через {0} ч.|あと{0}時間で更新
New ones in {n} hours|{0}小时后刷新|Новые через {0} ч.|あと{0}時間で更新
Once only|一次性|Разовые|1回限り
Fight 3 battles|进行3场对战|Проведите 3 боя|3回バトルする
Win 2 battles|赢得2场对战|Победите 2 раза|2回勝つ
Win an online battle|赢得1场在线对战|Победите в бою онлайн|オンラインで1回勝つ
Win 10 battles|赢得10场对战|Победите 10 раз|10回勝つ
Beat the Bedtime King|打败睡前之王|Победите Короля Сна|おやすみキングに勝つ
Beat {s} first|先打败{0}|Сначала победите: {0}|先に{0}を倒そう
Beat {s}|打败{0}|Победите: {0}|{0}に勝つ
Rematch|再战|Реванш|再戦
Fight|挑战|В бой|たたかう
{s}, {n} creatures each.|{0}，每方{1}只怪物。|{0}, по {1} монстров.|{0}、各{1}体。
The Little Pillow|小枕头|Маленькая подушка|小さなまくら
The Patchwork Quilt|拼布被子|Лоскутное одеяло|パッチワークの毛布
The Starry Play Mat|星空游戏垫|Звёздный коврик|星空のプレイマット
The Midnight Picnic|午夜野餐|Полночный пикник|真夜中のピクニック
The Spilled Swamp|打翻的沼泽|Пролитое болото|こぼれた沼
The Burning Rug|燃烧的地毯|Горящий ковёр|燃えるじゅうたん
The Torn Mattress|破床垫|Рваный матрас|やぶれたマットレス
Nibs|尼布斯|Нибс|ニブス
Gran Gristle|软骨奶奶|Бабка Хрящ|グリッスルばあさん
Boris Bulb|灯泡鲍里斯|Борис Глаз|ボリス・バルブ
Mrs. Suds|泡沫太太|Миссис Пена|サッズ夫人
The Pop Twins|爆爆双胞胎|Близнецы Бум|ポップ兄弟
Count Drizzle|细雨伯爵|Граф Морось|しとしと伯爵
Sister Sting|毒刺修女|Сестра Жало|シスター・スティング
Old Frosty|老冰霜|Старый Мороз|フロスティじいさん
The Bedtime King|睡前之王|Король Сна|おやすみキング
Chews ankles. Not very bright.|爱咬脚踝，不太聪明。|Грызёт лодыжки. Не очень умён.|足首をかじる。あまり賢くない。
Wants a hug.|想要抱抱。|Хочет обниматься.|ハグしてほしい。
Never blinks. Keep out of his line of sight.|从不眨眼。别进入他的视线。|Никогда не моргает. Не попадайтесь на глаза.|まばたきしない。視線に入るな。
You missed a spot.|你漏洗了一块。|Вы пропустили пятно.|そこ、洗い残してるよ。
Everything they own explodes.|他们的东西都会爆炸。|Всё, что у них есть, взрывается.|持ち物はぜんぶ爆発する。
Comes in over the water.|从水面上飘来。|Приходит по воде.|水の上をやってくる。
This will only hurt a lot.|只会非常疼而已。|Будет всего лишь очень больно.|すごく痛いだけだよ。
Has been humming in the kitchen for years.|在厨房里嗡嗡响了好多年。|Много лет гудит на кухне.|何年も台所でうなっている。
He was yours once.|他曾经是你的。|Когда-то он был вашим.|昔はあなたのものだった。
Counting points…|正在统计积分…|Считаем очки…|集計中…
Can't reach the ranking. Close this and try again.|无法连接排行榜，请关闭后重试。|Рейтинг недоступен. Закройте и попробуйте снова.|ランキングに接続できません。閉じてもう一度お試しください。
In the published game on Builda, everyone who fights a battle shows up here. Beat Nibs for your first 10 points.|在 Builda 正式版中，参加过对战的玩家都会出现在这里。打败尼布斯可得首个10分。|В опубликованной игре на Builda здесь видны все, кто сражался. Победите Нибса и получите 10 очков.|Builda公開版では、バトルした全員がここに載ります。ニブスに勝つと最初の10ポイント。
Fight any battle to join the ranking. Beating Nibs gives 10 points, an online win 30.|打一场就能上榜。打败尼布斯得10分，在线胜利得30分。|Проведите бой, чтобы попасть в рейтинг. Нибс даёт 10 очков, победа онлайн 30.|1回バトルすれば参加。ニブスに勝つと10、オンライン勝利で30ポイント。
Someone in the dark|黑暗中的某人|Кто-то в темноте|暗闇のだれか
My battles|我的战绩|Мои бои|バトル履歴
Your last 30 battles, on this device.|本设备上最近30场对战。|Последние 30 боёв на этом устройстве.|この端末の最近30戦。
Last battle: {n} won, {n} lost.|最近1场：{0}胜{1}负。|Последний бой: побед {0}, поражений {1}.|最近1戦：{0}勝{1}敗。
Last {n} battles: {n} won, {n} lost.|最近{0}场：{1}胜{2}负。|Последние бои ({0}): побед {1}, поражений {2}.|最近{0}戦：{1}勝{2}敗。
No battles yet. Finish one and it shows up here.|还没有战绩。打完一场就会显示在这里。|Боёв пока нет. Закончите один, и он появится здесь.|まだ履歴がありません。バトルするとここに表示されます。
Blue against Red|蓝方对红方|Синие против красных|青 対 赤
Won|胜利|Победа|勝ち
Lost|失败|Поражение|負け
Draw|平局|Ничья|引き分け
Blue won|蓝方胜|Синие победили|青の勝ち
Red won|红方胜|Красные победили|赤の勝ち
{s}, {n} turn, {s}|{0}，{1}回合，{2}|{0}, ходов: {1}, {2}|{0}、{1}ターン、{2}
{s}, {n} turns, {s}|{0}，{1}回合，{2}|{0}, ходов: {1}, {2}|{0}、{1}ターン、{2}
{s}. Shards:|{0}。水晶：|{0}. Кристаллы:|{0}。クリスタル：
to|比|:|対
just now|刚刚|только что|たった今
{n} minute ago|{0}分钟前|{0} мин. назад|{0}分前
{n} minutes ago|{0}分钟前|{0} мин. назад|{0}分前
{n} hour ago|{0}小时前|{0} ч. назад|{0}時間前
{n} hours ago|{0}小时前|{0} ч. назад|{0}時間前
{n} day ago|{0}天前|{0} дн. назад|{0}日前
{n} days ago|{0}天前|{0} дн. назад|{0}日前
Shard shattered|水晶破碎|Кристалл разбит|クリスタル破壊
Out of creatures|怪物耗尽|Монстры кончились|モンスター全滅
Lights out|熄灯|Отбой|消灯
Left the battle|离开对战|Выход из боя|途中退出
Ran out of time|超时|Время вышло|時間切れ
Online|在线|Онлайн|オンライン
Same device|同一设备|Одно устройство|同じ端末
+{n} points|+{0} 积分|Очки: +{0}|+{0}ポイント
+{n} ranking points|+{0} 排行积分|Очки рейтинга: +{0}|ランキング+{0}ポイント
{n} player online|{0}名玩家在线|Игроков онлайн: {0}|オンライン：{0}人
{n} players online|{0}名玩家在线|Игроков онлайн: {0}|オンライン：{0}人
{n} player looking for a battle|{0}名玩家正在寻找对手|Ищут соперника: {0}|対戦相手を探している人：{0}人
{n} players looking for a battle|{0}名玩家正在寻找对手|Ищут соперника: {0}|対戦相手を探している人：{0}人
Multiplayer. {s}|多人对战。{0}|Мультиплеер. {0}|マルチプレイ。{0}
Not now|暂时不要|Не сейчас|あとで
Battle|对战|В бой|対戦する
Event|活动|Событие|イベント
Coming soon|即将开始|Уже скоро|近日開催
Battle a player|与玩家对战|Бой с игроком|プレイヤーと対戦
Find an opponent|寻找对手|Найти соперника|対戦相手をさがす
Online, one on one|在线，一对一|Онлайн, один на один|オンライン1対1
Play a friend|和好友对战|Бой с другом|フレンドと対戦
Online, with a code|在线，使用房间码|Онлайн, по коду|オンライン（コード）
Take turns|轮流操作|По очереди|交代でプレイ
Online you bring your own eight, and every card counts as level 1.|在线对战使用你自己的八张卡，全部按1级计算。|Онлайн вы играете своей восьмёркой, все карты 1-го уровня.|オンラインでは自分の8枚を使用。全カードLv1扱い。
Online needs Builda|在线对战需要 Builda|Онлайн работает в Builda|オンラインにはBuildaが必要
Open Dreadlings in the Builda app to battle other players. Two players on one device works everywhere.|请在 Builda 应用中打开本游戏与其他玩家对战。同设备双人模式随处可玩。|Откройте Dreadlings в приложении Builda, чтобы сражаться с другими. Вдвоём на одном устройстве можно везде.|他のプレイヤーと戦うにはBuildaアプリで開いてください。同じ端末での2人対戦はどこでも遊べます。
OK|好|ОК|OK
Got a code?|有房间码？|Есть код?|コードを持ってる？
Paste it here|粘贴到这里|Вставьте сюда|ここに貼り付け
Join|加入|Войти|参加
Make a code|生成房间码|Создать код|コードを作る
Back|返回|Назад|もどる
Cancel|取消|Отмена|キャンセル
Looking for an opponent|正在寻找对手|Ищем соперника|対戦相手をさがしています
Waiting for your friend|等待好友加入|Ждём друга|フレンドを待っています
Pay once to open every present. Your points already count.|付一次即可打开所有礼物。积分已经在累计。|Плати один раз и открывай все подарки. Очки уже идут.|一度払えば全部のプレゼントを開けられます。ポイントはもうたまっています。
You need {n} coins to join.|加入需要{0}金币。|Для входа нужно {0} монет.|参加には{0}コイン必要です。
Joining|正在加入|Входим|参加中
Under the bed…|在床底下找…|Под кроватью…|ベッドの下で…
Nobody is here yet|暂时没有人|Пока никого нет|まだだれもいません
Play the computer while you wait. We keep looking, and your match is saved if a player turns up.|等待时先和电脑对战。我们会继续寻找，找到玩家时你的对战会自动保存。|Сыграйте с компьютером, пока ждёте. Поиск продолжится, а ваш бой сохранится, если найдётся игрок.|待っている間はコンピューターと対戦。さがし続け、見つかったら今のバトルは保存されます。
Play the computer|和电脑对战|Против компьютера|コンピューターと対戦
Continue my match|继续我的对战|Продолжить мой бой|バトルを続ける
while you wait|边玩边等|пока ждёте|待っている間に
Opponent found!|找到对手！|Соперник найден!|対戦相手が見つかった！
Search stopped|已停止寻找|Поиск остановлен|検索を中止しました
Send this code to your friend. They tap Multiplayer, then Play a friend, and paste it there.|把房间码发给好友。对方点“多人对战”，再点“和好友对战”，粘贴即可。|Отправьте код другу. Ему нужно нажать «Мультиплеер», затем «Бой с другом» и вставить код.|コードをフレンドに送ろう。「マルチプレイ」→「フレンドと対戦」に貼り付けてもらってください。
Copy code|复制|Скопировать|コピー
Copied|已复制|Скопировано|コピーしました
That room is already full.|房间已满。|Комната уже занята.|その部屋は満員です。
No room has that code. It may have closed.|没有这个房间，可能已关闭。|Комнаты с таким кодом нет. Возможно, она закрыта.|その部屋はありません。閉じた可能性があります。
That room has closed.|房间已关闭。|Комната закрыта.|その部屋は閉じました。
The room closed.|房间已关闭。|Комната закрылась.|部屋が閉じました。
Your last battle is still closing. Wait half a minute, then try again.|上一场还在结束中，请等半分钟再试。|Прошлый бой ещё закрывается. Подождите полминуты.|前のバトルの終了処理中です。30秒ほど待ってください。
Nobody turned up this time. Try again, or play a friend.|这次没有人来。再试一次，或和好友对战。|Никто не пришёл. Попробуйте снова или позовите друга.|だれも来ませんでした。もう一度さがすか、フレンドと対戦しよう。
Online battles work once the game is published.|游戏发布后才能在线对战。|Онлайн-бои заработают после публикации игры.|オンライン対戦はゲーム公開後に使えます。
Update the game to battle online.|请更新游戏后再在线对战。|Обновите игру, чтобы играть онлайн.|オンライン対戦にはゲームの更新が必要です。
Couldn't reach the battle server. Check your connection and try again.|无法连接对战服务器，请检查网络后重试。|Нет связи с сервером. Проверьте подключение и попробуйте снова.|サーバーに接続できません。通信環境を確認してください。
The connection was lost for too long, so the battle ended.|断线时间过长，对战已结束。|Связь пропала надолго, и бой закончился.|通信が長く切れたため、バトルは終了しました。
No battle|对战取消|Боя не будет|バトルなし
Your rival is back|对手回来了|Соперник вернулся|相手がもどりました
Your rival lost connection. Waiting up to 30 seconds|对手断线，最多等待30秒|Соперник отключился. Ждём до 30 секунд|相手の通信が切れました。最大30秒待ちます
Reconnecting…|正在重连…|Переподключение…|再接続中…
Rival|对手|Соперник|ライバル
Open somewhere else|已在别处打开|Открыто в другом месте|別の画面で開いています
Can't reach your save|无法读取存档|Нет связи с сохранением|セーブに接続できません
Dreadlings is running on another screen with your account.|你的账号正在另一个屏幕上运行本游戏。|Игра уже запущена с вашей учётной записью на другом экране.|同じアカウントで別の画面が起動中です。
Check your connection, then try again.|请检查网络后重试。|Проверьте подключение и попробуйте снова.|通信環境を確認して、もう一度お試しください。
Play here|在这里玩|Играть здесь|ここで遊ぶ
Try again|再试一次|Ещё раз|もう一度
Later|稍后|Позже|あとで
Pick a board|选择棋盘|Выберите поле|盤をえらぶ
Small|小|Малое|小
Large|大|Большое|大
{n} creatures each|每方{0}只怪物|по {0} монстров|各{0}体
Blue|蓝方|Синие|青
Red|红方|Красные|赤
Drop your match?|放弃当前对战？|Бросить бой?|バトルをやめる？
You have a match in progress against {s}. Starting a new one ends it.|你正在和{0}对战。开始新对战会结束它。|У вас идёт бой ({0}). Новый бой завершит его.|{0}とのバトルが進行中です。新しく始めると終了します。
Start new match|开始新对战|Новый бой|新しく始める
Your turn|你的回合|Ваш ход|あなたの番
{s}'s turn|{0}的回合|Ходит: {0}|{0}の番
{n} left|剩{0}|ещё {0}|残り{0}
Turn {n}|第{0}回合|Ход {0}|ターン{0}
Lights out in {n} turns|{0}回合后熄灯|Отбой через ходов: {0}|あと{0}ターンで消灯
Lights out in {n}|{0}回合后熄灯|Отбой через {0}|消灯まで{0}
End turn|结束回合|Конец хода|ターン終了
Undo|撤销|Отмена|もどす
Skip tips|跳过提示|Без подсказок|ヒントを消す
Now tap a glowing blue mouse hole. Your creature climbs out of it.|点一个发光的蓝色老鼠洞，怪物会从里面爬出来。|Теперь нажмите на светящуюся синюю норку. Монстр вылезет из неё.|光る青いネズミ穴をタップ。モンスターが出てくる。
Tap a card to summon a creature. The number on it is its price in puzzle pieces.|点卡片召唤怪物。上面的数字是所需拼图块。|Нажмите на карту, чтобы призвать монстра. Число на ней: цена в кусочках пазла.|カードをタップして召喚。数字は必要なピース数。
Tap the red enemy to attack. If you see Attack and Skill buttons, Skill is stronger but needs rest.|点红色敌人进行攻击。若出现“攻击”和“技能”，技能更强但需要休息。|Нажмите на красного врага, чтобы ударить. «Навык» сильнее «Атаки», но требует отдыха.|赤い敵をタップして攻撃。「スキル」は強いが休みが必要。
An enemy is in reach! Tap your creature first.|敌人在范围内！先点你的怪物。|Враг рядом! Сначала нажмите на своего монстра.|敵が届く距離に！まず自分のモンスターをタップ。
Tap a blue hex to walk there. Each creature has 2 actions a turn.|点蓝色格子移动。每只怪物每回合有2次行动。|Нажмите на синюю клетку, чтобы идти. У монстра 2 действия за ход.|青いマスをタップして移動。1ターンに2回行動できる。
Tap your creature to see where it can go.|点你的怪物，看看它能去哪里。|Нажмите на своего монстра, чтобы увидеть, куда он может пойти.|モンスターをタップすると移動先がわかる。
Stop on a puzzle gap to claim it. While you hold more gaps, the enemy shard is hurt every turn.|停在拼图空位上即可占领。只要你占领得更多，敌方水晶每回合都会受伤。|Остановитесь на ячейке пазла, чтобы занять её. Пока у вас их больше, вражеский кристалл теряет здоровье каждый ход.|パズルのくぼみに止まると占領。相手より多く持っている間、敵クリスタルは毎ターン傷つく。
Use the actions you have left, then tap End turn. Break the red shard to win!|用完剩余行动后点“结束回合”。打碎红色水晶就赢了！|Используйте оставшиеся действия и нажмите «Конец хода». Разбейте красный кристалл!|残りの行動を使ったら「ターン終了」。赤いクリスタルを壊せば勝ち！
Nothing left to do. Tap End turn.|没有可做的了。点“结束回合”。|Больше нечего делать. Нажмите «Конец хода».|もうできることがない。「ターン終了」をタップ。
{s} is plotting|{0}正在盘算|{0} замышляет|{0}がたくらみ中
Needs {n} puzzle pieces. You have {n}.|需要{0}块拼图，你有{1}块。|Нужно кусочков: {0}. У вас {1}.|ピースが{0}必要。今は{1}。
You have {n} creatures out, the most this board allows|场上已有{0}只怪物，达到上限|На поле уже {0} монстров, больше нельзя|すでに{0}体。この盤の上限です
Tap a glowing mouse hole to summon|点发光的老鼠洞召唤|Нажмите на светящуюся норку|光るネズミ穴をタップして召喚
Both mouse holes are blocked. Move someone off first.|两个老鼠洞都被挡住了，先移开一个。|Обе норки заняты. Сначала освободите одну.|ネズミ穴が両方ふさがっている。先にどかそう。
Tap a red enemy to use {s}|点红色敌人使用“{0}”|Нажмите на врага: {0}|赤い敵をタップ：{0}
Tap a red enemy to attack, or a blue hex to move|点红色敌人攻击，或点蓝格移动|Красный враг: атака, синяя клетка: ход|赤い敵で攻撃、青いマスで移動
Tap a blue hex to move|点蓝色格子移动|Нажмите на синюю клетку|青いマスをタップして移動
Frozen solid until next turn|冻住了，下回合恢复|Заморожен до следующего хода|次のターンまで凍っている
Snared. It can move again next turn|被缠住了，下回合才能移动|В паутине. Пойдёт на следующем ходу|からまっている。次のターンに動ける
Done for this turn|本回合已行动完|На этот ход всё|このターンは行動ずみ
Every card is used. End your turn.|卡片已用完，结束回合吧。|Все карты сыграны. Завершите ход.|カードは使いきった。ターンを終了しよう。
Nothing left to do. End your turn.|没有可做的了，结束回合吧。|Больше нечего делать. Завершите ход.|できることがない。ターンを終了しよう。
Pick a card to summon, or tap a creature to move|选卡召唤，或点怪物移动|Выберите карту или нажмите на монстра|カードで召喚、またはモンスターをタップ
Tap a creature with a pulsing ring|点有光圈闪动的怪物|Нажмите на монстра с мигающим кольцом|光る輪のモンスターをタップ
Your next cards|接下来的卡牌|Следующие карты|次のカード
When you summon a creature, one of these takes its place.|召唤怪物后，会有一张补上它的位置。|Призовёте монстра — одна из этих карт займёт его место.|モンスターを出すと、この中の1枚が代わりに入る。
{n} more|还有{0}张|ещё {0}|あと{0}枚
Actions left: {n} of 2|剩余行动：{0}/2|Действий: {0} из 2|残り行動：{0}/2
{s} is resting: ready in {n} turn|{0}休息中：{1}回合后可用|{0}: отдых, ходов {1}|{0}は休み中：あと{1}ターン
{s} is resting: ready in {n} turns|{0}休息中：{1}回合后可用|{0}: отдых, ходов {1}|{0}は休み中：あと{1}ターン
Frozen this turn|本回合被冻住|Заморожен на этот ход|このターンは凍結
Snared: can't move, can attack|被缠住：不能移动，可以攻击|В паутине: не ходит, но бьёт|からまり中：移動不可、攻撃可
On fire, {n} more turns|着火，还剩{0}回合|Горит, ещё ходов: {0}|炎上、あと{0}ターン
Poisoned, {n} more turns|中毒，还剩{0}回合|Отравлен, ещё ходов: {0}|毒、あと{0}ターン
Lava: 100 damage to walkers who stop or start a turn here|熔岩：停在或从这里开始回合受100伤害|Лава: 100 урона, если встать или начать ход здесь|溶岩：止まるかターン開始で100ダメージ
Swamp: costs walkers two steps|沼泽：进入需要两步|Болото: стоит два шага|沼：入るのに2歩かかる
Poison ground: stop here and take 70 damage a turn for 3 turns|毒地：停留后3回合内每回合受70伤害|Ядовитая земля: 70 урона за ход, 3 хода|毒の床：止まると3ターン70ダメージ
Abyss: a creature thrown in is gone for good. Flyers cross it.|深渊：被扔进去就彻底消失。会飞的可以越过。|Бездна: кого столкнут, тот пропал. Летуны пролетают.|奈落：落とされると消滅。飛ぶものは通れる。
End your turn?|结束回合？|Завершить ход?|ターンを終了する？
{n} of your creatures can still move or attack.|还有{0}只怪物可以行动。|Могут действовать монстров: {0}.|まだ{0}体が行動できる。
You can still summon with {n} puzzle piece.|还有{0}块拼图可以召唤。|Ещё можно призвать: кусочков {0}.|ピース{0}で召喚できる。
You can still summon with {n} puzzle pieces.|还有{0}块拼图可以召唤。|Ещё можно призвать: кусочков {0}.|ピース{0}で召喚できる。
{n} of your creatures can still move or attack. You can still summon with {n} puzzle piece.|还有{0}只怪物可以行动，还有{1}块拼图可以召唤。|Могут действовать монстров: {0}. Кусочков для призыва: {1}.|まだ{0}体が行動でき、ピース{1}で召喚もできる。
{n} of your creatures can still move or attack. You can still summon with {n} puzzle pieces.|还有{0}只怪物可以行动，还有{1}块拼图可以召唤。|Могут действовать монстров: {0}. Кусочков для призыва: {1}.|まだ{0}体が行動でき、ピース{1}で召喚もできる。
{s} plays next.|接下来轮到{0}。|Следующий ход: {0}.|次は{0}の番。
Keep playing|继续行动|Играть дальше|続ける
Online battle|在线对战|Онлайн-бой|オンラインバトル
The clock keeps running. Leaving now counts as a loss.|计时不会停止。现在离开算输。|Время идёт. Выход засчитают как поражение.|時計は止まりません。今やめると負けになります。
Paused|已暂停|Пауза|一時停止
Your match is saved. You can leave and continue it later.|对战已保存，可以离开，以后再继续。|Бой сохранён. Можно выйти и продолжить позже.|バトルは保存ずみ。あとで続きから遊べます。
Back to match|返回对战|Вернуться в бой|バトルにもどる
Turn sound on|打开声音|Включить звук|音を出す
Turn sound off|关闭声音|Выключить звук|音を消す
Turn music off|关闭音乐|Выключить музыку|BGMを消す
Turn timer off|关闭计时|Выключить таймер|タイマーを切る
Turn timer on|打开计时|Включить таймер|タイマーを使う
Normal speed|正常速度|Обычная скорость|ふつうの速さ
Faster fights|加快战斗|Ускорить бой|バトルを速く
Leave match|离开对战|Выйти из боя|バトルを出る
Give up|认输|Сдаться|降参
A draw|平局|Ничья|引き分け
You rule the dark|你统治了黑暗|Тьма теперь ваша|闇の王になった
{s} is beaten|打败了{0}|Побеждён: {0}|{0}を倒した
You beat {s}|你打败了{0}|Вы победили: {0}|{0}に勝った
{s} wins|{0}获胜|Победа: {0}|{0}の勝ち
Nobody has a creature left, and both shards are just as bright.|双方都没有怪物了，两颗水晶一样亮。|Монстров не осталось, и оба кристалла светят одинаково.|両者モンスターなし。クリスタルの輝きも同じ。
{s} ran out of creatures to defend the shard.|{0}没有怪物守护水晶了。|Некому защищать кристалл: {0}.|{0}はクリスタルを守るモンスターがいなくなった。
Lights out, and both shards are glowing just as bright.|熄灯了，两颗水晶一样亮。|Отбой. Оба кристалла светят одинаково.|消灯。クリスタルの輝きは同じ。
Lights out. The brighter shard wins.|熄灯了，更亮的水晶获胜。|Отбой. Побеждает более яркий кристалл.|消灯。より輝くクリスタルの勝ち。
They left the battle.|对方离开了对战。|Соперник покинул бой.|相手が退出しました。
You left the battle.|你离开了对战。|Вы покинули бой.|あなたが退出しました。
They ran out of time twice.|对方两次超时。|Соперник дважды не успел.|相手が2回時間切れ。
You ran out of time twice.|你两次超时。|Вы дважды не успели.|あなたが2回時間切れ。
They ran out of creatures to defend their shard.|对方没有怪物守护水晶了。|У соперника не осталось защитников.|相手を守るモンスターがいなくなった。
You ran out of creatures to defend your shard.|你没有怪物守护水晶了。|У вас не осталось защитников.|守るモンスターがいなくなった。
Play again|再玩一次|Ещё раз|もう一度
Find another|再找一个|Ещё соперник|次の相手をさがす
Next rival|下一个对手|Следующий|次のライバル
Bedroom|卧室|Спальня|寝室
This match no longer counts|这场对战已失效|Этот бой уже не считается|このバトルは無効です
A newer one was started, maybe on another device.|可能在另一台设备上开始了新的对战。|Начат более новый бой, возможно, на другом устройстве.|別の端末などで新しいバトルが始まりました。
{s} joins your dreadlings.|{0}加入了你的怪物。|Новый монстр: {0}.|{0}が仲間に加わった。
You had {n} puzzle pieces left. Summon more creatures early.|你还剩{0}块拼图。早点多召唤怪物。|У вас осталось кусочков: {0}. Призывайте монстров раньше.|ピースが{0}残っていた。早めにもっと召喚しよう。
You had no creatures left to defend. Pull hurt ones back, and mix cheap cards with strong ones.|没有怪物可以防守了。让受伤的后退，并把便宜卡和强卡搭配使用。|Защищать кристалл стало некому. Отводите раненых и берите и дешёвые, и сильные карты.|守るモンスターがいなくなった。傷ついたら下げて、安いカードと強いカードを混ぜよう。
They held more puzzle gaps: {n} to {n}. That hurts your shard every turn, so claim gaps early.|对方占领的拼图空位更多：{0}比{1}。你的水晶每回合都会受伤，要早点占领。|Соперник держал больше ячеек пазла: {0} против {1}. Из-за этого ваш кристалл страдает каждый ход. Занимайте их раньше.|くぼみの数で負けていた（{0}対{1}）。毎ターンクリスタルが傷つくので、早めに占領しよう。
So close! Their shard had only {n} left.|就差一点！对方水晶只剩{0}。|Почти! У их кристалла оставалось всего {0}.|おしい！相手のクリスタルは残り{0}だった。
Level up your team in Dreadlings, or try a different eight.|去“怪物”升级队伍，或换八只试试。|Улучшите команду в разделе «Монстры» или соберите другую восьмёрку.|「モンスター」でチームを強化するか、別の8体を試そう。
Win|胜利|Победа|勝利
Shatter the other player's dream shard before they shatter yours. It cracks as you damage it. You also win if the other player has no creature on the board and none left to summon.|在对方打碎你的梦境水晶之前，先打碎对方的。受伤时水晶会开裂。如果对方场上没有怪物，也没有可召唤的，你也获胜。|Разбейте кристалл снов соперника раньше, чем он разобьёт ваш. Победа и в том случае, если у соперника нет монстров ни на поле, ни в запасе.|相手より先にドリームクリスタルを壊そう。傷つくほどひびが入る。相手の盤上にも手持ちにもモンスターがいなくなれば、それも勝ち。
Moved to the wrong hex? Tap Undo to take the step back. It works until you attack, summon or end your turn, but not in online battles.|走错格子了？点“撤销”退回。攻击、召唤或结束回合前有效，在线对战不可用。|Не туда пошли? Нажмите «Отмена». Работает до атаки, призыва или конца хода, но не в онлайн-боях.|マスを間違えたら「もどす」。攻撃・召喚・ターン終了の前まで有効。オンラインでは使えない。
Summon|召唤|Призыв|召喚
Spend puzzle pieces on a card, then tap one of your glowing mouse holes. Every card works once a battle. A small board holds 5 creatures a side, a large one 8.|用拼图块选择卡片，再点发光的老鼠洞。每张卡每场只能用一次。小棋盘每方最多5只，大棋盘8只。|Потратьте кусочки пазла на карту и нажмите на светящуюся норку. Каждая карта действует раз за бой. На малом поле до 5 монстров, на большом до 8.|ピースを払ってカードを選び、光るネズミ穴をタップ。カードは1バトル1回。小さい盤は5体、大きい盤は8体まで。
Each creature has two actions a turn: move twice, attack twice, or one of each, in any order. New creatures can act right away. Tap your creature, then the red enemy you want to hit. Melee hits the hex next to it; Range 3 reaches three hexes. If the enemy is too far, your creature walks closer first. You have 60 seconds a turn; the pause menu can switch the timer off.|每只怪物每回合行动两次：移动两次、攻击两次或各一次，顺序随意。新召唤的可以立刻行动。先点你的怪物，再点红色敌人。近战只能打相邻格，射程3可打三格。敌人太远时会先走近。每回合60秒，可在暂停菜单关闭计时。|У каждого монстра два действия за ход: два хода, две атаки или то и другое. Новые действуют сразу. Нажмите на своего монстра, затем на красного врага. Вблизи бьют соседнюю клетку, дальность 3 достаёт на три. Если враг далеко, монстр сначала подойдёт. На ход 60 секунд, таймер можно выключить в паузе.|1ターンに2回行動：移動2回、攻撃2回、または1回ずつ。出したばかりでも動ける。自分のモンスター、次に赤い敵をタップ。近接はとなり、射程3は3マス先まで。遠い敵には自動で近づく。制限時間は60秒、一時停止メニューで切れる。
Skills|技能|Навыки|スキル
Most skills work by themselves. Strong ones rest 1 or 2 turns after use, so you choose: tap Skill or Attack in the creature's box, then the enemy. The number over a creature counts down its rest.|大多数技能自动生效。强力技能用后要休息1到2回合，所以由你选择：在怪物信息框点“技能”或“攻击”，再点敌人。怪物头上的数字是剩余休息回合。|Большинство навыков работает само. Сильные отдыхают 1–2 хода, поэтому выбирайте: «Навык» или «Атака», затем враг. Число над монстром показывает, сколько отдыхать.|多くのスキルは自動で発動。強いスキルは使うと1〜2ターン休むので、「スキル」か「攻撃」を選んでから敵をタップ。頭上の数字は残りの休み。
Puzzle gaps|拼图空位|Ячейки пазла|パズルのくぼみ
End a move on a puzzle gap to claim it. Taking the lead in gaps hits the other player's shard for {n}. Then, at the start of each of your turns, it loses {n} for every gap you hold more than they do, up to {n}, until they take gaps back. If you hold the same number, or fewer, it does no damage. Each gap you hold also gives an extra puzzle piece every turn.|移动后停在拼图空位即可占领。占领数领先时，对方水晶立刻减少{0}。之后每到你的回合开始，你每比对方多占一个空位，对方水晶就减少{1}，最多{2}，直到对方夺回。数量相同或更少则没有伤害。每个空位每回合还多给一块拼图。|Закончите ход на ячейке пазла, чтобы занять её. Выйдя вперёд по ячейкам, вы сразу отнимаете у кристалла соперника {0}. Затем в начале каждого вашего хода он теряет {1} за каждую ячейку, на которую вы впереди, но не больше {2}, пока соперник их не отобьёт. При равенстве или отставании урона нет. Каждая ячейка также даёт кусочек пазла за ход.|くぼみの上で移動を終えると占領。占領数でリードすると、すぐ相手クリスタルに{0}ダメージ。その後、自分のターンが始まるたびに、相手より多い1つにつき{1}、最大{2}のダメージ。取り返されるまで続く。同数以下ならダメージなし。1つにつき毎ターンピースも+1。
Ground|地形|Местность|地形
Swamp takes two steps to enter. Lava burns for 100 when a creature stops on it or starts a turn there. Poison ground poisons. An abyss swallows anyone shoved into it, whatever their health. Flyers ignore all four. Tap a hex to read it.|进入沼泽要两步。停在熔岩上或从那里开始回合会受100伤害。毒地会中毒。被推入深渊的怪物直接消失。会飞的不受影响。点格子可查看说明。|Болото стоит два шага. Лава жжёт на 100, если встать на неё или начать на ней ход. Ядовитая земля отравляет. Бездна поглощает любого, кого в неё столкнут. Летунам всё нипочём. Нажмите на клетку, чтобы прочитать.|沼は入るのに2歩。溶岩は止まるかターン開始で100ダメージ。毒の床は毒になる。奈落に落とされると体力に関係なく消滅。飛ぶものは全部平気。マスをタップで説明。
When both players run out of puzzle pieces, three turns remain. Then the brighter shard wins.|双方拼图块都用完后，还剩三回合。之后更亮的水晶获胜。|Когда у обоих кончатся кусочки, останется три хода. Затем победит более яркий кристалл.|両者のピースがなくなると残り3ターン。その後、より輝くクリスタルの勝ち。
Tiers|稀有度|Редкость|レア度
The ghosts on a card show how rare it is:|卡上的小幽灵表示稀有度：|Призраки на карте показывают редкость:|カードのおばけはレア度を表す：
. Dreadlings lists the exact chance of each card.|。“怪物”里有每张卡的准确概率。|. Точные шансы указаны в разделе «Монстры».|。正確な確率は「モンスター」で確認できる。
Look around|查看四周|Осмотреться|見わたす
Drag to pan, pinch or scroll to zoom, tap any creature to read it.|拖动平移，双指或滚轮缩放，点怪物查看信息。|Тяните, чтобы двигать, сводите пальцы для масштаба, нажмите на монстра, чтобы прочитать о нём.|ドラッグで移動、ピンチかスクロールで拡大、タップで説明。
Got it|明白了|Понятно|わかった
Teach me in a battle|在对战中教我|Научите меня в бою|バトルで教えて
Missed|未命中|Мимо|ミス
−{n} attack|攻击 −{0}|Атака −{0}|攻撃 −{0}
+{n} attack|攻击 +{0}|Атака +{0}|攻撃 +{0}
Aaah!|啊啊啊！|А-а-а!|うわああ！
In the lead!|领先！|Впереди!|リード！
Still behind: no damage|仍然落后：无伤害|Пока позади: без урона|まだ不利：ダメージなし
Even: no damage|持平：无伤害|Поровну: без урона|同数：ダメージなし
Poisoned|中毒|Яд|毒
Frozen|冰冻|Заморожен|凍結
Snared|缠住|В паутине|からまり
On fire|着火|Горит|炎上
Last alarm|最后的闹铃|Последний звонок|最後のアラーム
Mouldy bite|发霉一咬|Плесневый укус|カビかじり
Wings|翅膀|Крылья|つばさ
Thorns|尖刺|Шипы|トゲ
Warm glow|温暖微光|Тёплый свет|あたたかな光
Bomb toss|扔炸弹|Бросок бомбы|爆弾投げ
Shove|推撞|Толчок|つきとばし
Blood draw|抽血|Забор крови|採血
Deep freeze|深度冷冻|Заморозка|急速冷凍
Tentacle sweep|触手横扫|Взмах щупалец|触手なぎ払い
Padding|厚垫|Набивка|ふかふか装甲
Sticky web|黏黏蛛网|Липкая паутина|ねばねばの巣
Long cord|长电话线|Длинный шнур|長いコード
Short circuit|短路|Замыкание|ショート
Last cut|最后一剪|Последний надрез|とどめの一切り
Seven years' bad luck|七年厄运|Семь лет несчастий|7年の不運
Something in the coats|衣堆里的东西|Что-то в пальто|コートの中の何か
Midnight feast|午夜大餐|Ночной пир|真夜中のごちそう
Fast roots|疯长的根|Быстрые корни|はやい根
Nobody under there|下面没有人|Там никого нет|中にはだれもいない
Losing patience|失去耐心|Терпение на исходе|がまんの限界
Two o'clock|两点钟|Два часа|2時
Dark setting|烤焦档|Сильная прожарка|こげ目モード
Lid up|举起盖子|Крышка-щит|ふたガード
Final chord|终曲和弦|Последний аккорд|最後の和音
Out of reach|够不着|Не достать|手がとどかない
Not quite gone|还没走远|Не совсем ушёл|まだ終わってない
Full steam|全速蒸汽|Полный пар|蒸気全開
By the door|门边埋伏|У двери|ドアのそば
Bad reception|信号不良|Помехи|電波障害
Switcheroo|掉包|Рокировка|いれかわり
Whiteout|白茫茫|Белая мгла|ホワイトアウト
Spin cycle|脱水模式|Отжим|脱水モード
Counts you|数着你|Считает вас|あなたを数える
Full tilt|全速冲锋|Во весь опор|全速力
Mount up|上马|По коням|騎乗
Nine lives|九条命|Девять жизней|九つの命
Finders keepers|谁捡归谁|Что нашёл, то моё|ひろった者勝ち
Slurp|吸溜|Хлюп|ずるずる
Dragon fire|龙焰|Драконье пламя|竜の炎
Little flame|小火苗|Огонёк|小さな炎
Cold breath|寒冷吐息|Ледяное дыхание|つめたい息
Bone call|白骨召唤|Зов костей|骨のよび声
Ghost gallop|幽灵疾驰|Призрачный галоп|ゴーストギャロップ
Tick-Tock|滴答|Тик-Так|チクタク
Odd Sock|单只袜|Носок|かたっぽ靴下
Crumb|饼干渣|Крошка|クラム
Brolly|雨伞怪|Зонтик|ブロリー
Peeper|偷窥眼|Глазун|のぞき目
Aunt Prickle|刺刺阿姨|Тётя Колючка|トゲおばさん
Waxwick|蜡芯|Огарок|ロウしん
Dr. Molar|臼齿博士|Доктор Зуб|奥歯はかせ
Jackpop|弹弹小丑|Джек-Хлоп|ジャックポップ
Hoovermaw|吸尘大口|Пылесос|すいこみ口
Nurse Nip|叮咬护士|Сестра Кусь|ナース・ニップ
Chillbert|冰箱伯特|Холодец|チルバート
The Plughole|下水口|Слив|排水口
Big Ted|大泰迪|Большой Тед|ビッグテッド
Mothilda|蛾尔达|Мотильда|モスティルダ
Knit Wit|毛线怪|Клубок|ニットウィット
Pip Cushion|针垫皮普|Подушечка|針山ピップ
Webster|蛛网韦伯|Паук Вебстер|ウェブスター
Dial M|夺命来电|Набери М|ダイヤルM
Zapkins|电电插头|Штепсель|ザップキンズ
Snippy|剪刀鸟|Чик-Чик|チョキ鳥
Cracked Nell|裂镜奈尔|Битая Нелл|ひびわれネル
Moth Manor|飞蛾宅|Дом Моли|蛾の館
The Underbed|床底怪|Подкроватник|ベッド下
Squeakers|吱吱鼠|Пискун|チューチュー
Brussel|食人菜|Капуста|ブラッセル
Dusty|白床单|Простыня|ダスティ
Patience|佩辛丝|Пейшенс|ペイシェンス
Cuckoo Klaus|布谷克劳斯|Кукушка Клаус|カッコウ時計
Toastmonger|吐司狂|Тостер|トースト屋
Binjamin|垃圾桶本|Бак Бен|ゴミ箱ベン
Grand Slammer|轰鸣钢琴|Рояль|ドカンピアノ
Dustin|灰尘兔|Пылёк|ホコリン
Goldie Gone|金鱼已逝|Рыбка|ゴールディ
Miss Piper|茶壶小姐|Мисс Свисток|ミス・パイパー
Mister Hook|挂钩先生|Мистер Крюк|フックさん
Static Stan|雪花斯坦|Телестэн|砂あらしスタン
Abra Cadaver|魔术尸帽|Абракадавр|アブラカダバ
Flurry|雪雪|Вьюга|フラリー
Spin Cyclone|旋风洗衣机|Стиралка|ぐるぐる洗濯機
Rusty|锈锈|Ржавый|ラスティ
Gulp|咕咚|Глот|ゴクン
Old Gnashers|老假牙|Вставные зубы|入れ歯じい
Catastrophe|灾难猫|Котострофа|ネコ大災害
Little Scraps|小废铁|Железка|スクラップくん
Wobbles|晃晃|Желейка|プルプル
Kite Wyrm|风筝龙|Змей|カイトワーム
Pilot Light|小蓝焰|Горелка|パイロット火
Icicle Drake|冰柱龙|Ледодрак|つららドレイク
Rattlewing|骨翼龙|Костокрыл|ラトルウィング
Night Mare|梦魇马|Кошмарина|ナイトメア
Sir Nodsoff|掉头爵士|Сэр Безголов|首なし卿
The Dullahan|无头骑士|Дуллахан|デュラハン
Blows up when smashed: 160 to everything next to it.|被打碎时爆炸：对周围所有单位造成160伤害。|Взрывается при гибели: 160 урона всем рядом.|倒されると爆発：まわり全員に160ダメージ。
Poisons: 70 damage a turn for 3 turns.|使目标中毒：3回合内每回合70伤害。|Отравляет: 70 урона за ход, 3 хода.|毒：3ターンのあいだ毎ターン70ダメージ。
Flies over furniture and pits.|可飞越家具和深坑。|Летает над мебелью и ямами.|家具や穴を飛びこえる。
Thorns: melee attackers take 90.|尖刺：近战攻击者受90伤害。|Шипы: атакующий вблизи получает 90.|トゲ：近接攻撃した相手に90ダメージ。
Each turn, heals friends next to it by 110.|每回合为相邻队友恢复110生命。|Каждый ход лечит соседних друзей на 110.|毎ターン、となりの味方を110回復。
Lobs bombs over furniture. Half damage around the target.|隔着家具扔炸弹，目标周围受一半伤害。|Кидает бомбы через мебель. Вокруг цели половина урона.|家具ごしに爆弾を投げる。まわりには半分のダメージ。
Shoves its target back. If it can't move, 100 extra.|把目标推后一格。推不动则额外100伤害。|Толкает цель назад. Если некуда, ещё 100 урона.|相手を1マス押す。動けなければ+100ダメージ。
Flies. Its fire burns on the hex for 1 turn: 100 damage to whoever stands there. Rests 2 turns.|会飞。喷出的火在格子上燃烧1回合：站在上面的受100伤害。休息2回合。|Летает. Её огонь горит на клетке 1 ход: 100 урона тому, кто там стоит. Отдых 2 хода.|飛行。炎がマスで1ターン燃え、そこに立つ者に100ダメージ。使用後2ターン休む。
Flies. Heals itself by half the damage it deals.|会飞。恢复造成伤害一半的生命。|Летает. Лечится на половину урона.|飛行。与えたダメージの半分を回復。
An enemy it smashes becomes a bone egg. A little skeleton dragon hatches from it 2 turns later.|被它打碎的敌人变成骨蛋，2回合后孵出小骨龙。|Разбитый враг становится костяным яйцом. Через 2 хода из него вылупится маленький костяной дракон.|倒した敵は骨のタマゴになる。2ターン後に小さな骨ドラゴンがかえる。
Hatches in {n} turn|{0}回合后孵化|Вылупится через {0} х.|あと{0}ターンでかえる
Hatches in {n} turns|{0}回合后孵化|Вылупится через {0} х.|あと{0}ターンでかえる
Bone Egg|骨蛋|Костяное яйцо|骨のタマゴ
Can't move or attack. Hatches in 2 turns, unless someone smashes it first.|不能移动或攻击。2回合后孵化，除非先被打碎。|Не ходит и не бьёт. Вылупится через 2 хода, если его не разобьют.|動けず攻撃もできない。壊されなければ2ターンでかえる。
Hatched|孵化了|Вылупился|かえった！
Rattlet|小骨龙|Костик|コツドラ
Small, brittle and loud.|又小又脆又吵。|Маленький, хрупкий и шумный.|小さくてもろくて、うるさい。
On fire: 100 damage to anyone who stops or starts a turn here|燃烧中：在此停留或开始回合的受100伤害|В огне: 100 урона тому, кто остановится или начнёт ход здесь|炎上中：ここで止まるかターンを始めると100ダメージ
Freezes: the target loses its next turn. Rests 2 turns.|冰冻：目标跳过下一回合。休息2回合。|Замораживает: цель пропускает ход. Отдых 2 хода.|凍結：相手は次のターン休み。使用後2ターン休む。
Hits every enemy next to it at once. Rests 1 turn.|同时攻击所有相邻敌人。休息1回合。|Бьёт всех врагов рядом. Отдых 1 ход.|となりの敵全員を攻撃。使用後1ターン休む。
Padded: every attack on it does 40 less.|厚垫：受到的每次攻击减少40。|Мягкий: каждая атака слабее на 40.|ふかふか：受ける攻撃を40減らす。
Snares: the target can't move on its next turn. Rests 1 turn.|缠住：目标下回合不能移动。休息1回合。|Опутывает: цель не ходит один ход. Отдых 1 ход.|からめる：相手は次のターン動けない。使用後1ターン休む。
Pulls its target one hex closer. Rests 1 turn.|把目标拉近一格。休息1回合。|Тянет цель на клетку ближе. Отдых 1 ход.|相手を1マス引きよせる。使用後1ターン休む。
The shock jumps to one more enemy beside the target for half damage. Rests 1 turn.|电流跳到目标旁的另一个敌人，造成一半伤害。休息1回合。|Разряд бьёт ещё одного врага рядом с целью вполсилы. Отдых 1 ход.|電撃がとなりの敵にも飛び、半分のダメージ。使用後1ターン休む。
Does 150 extra to anyone below half health.|对生命低于一半的目标额外造成150伤害。|Ещё 150 урона тем, у кого меньше половины здоровья.|体力が半分未満の相手に+150ダメージ。
Throws back a third of the damage from every attack, at any distance.|反弹每次攻击三分之一的伤害，不限距离。|Возвращает треть урона от любой атаки с любого расстояния.|どの距離の攻撃でも、ダメージの3分の1をはね返す。
When smashed, a Mothilda flutters out.|被打碎时飞出一只蛾尔达。|При гибели вылетает Мотильда.|倒されるとモスティルダが飛び出す。
Swallows what it smashes and heals 400.|吞下打碎的敌人，恢复400生命。|Глотает убитого и лечится на 400.|倒した相手をのみこみ400回復。
Gains 20 attack at the start of each turn, five times.|每回合开始时攻击+20，最多五次。|+20 к атаке в начале хода, до пяти раз.|毎ターン開始時に攻撃+20（5回まで）。
The first attack on it goes straight through and does nothing.|受到的第一次攻击直接穿过，没有效果。|Первая атака проходит насквозь без урона.|最初の攻撃はすりぬけて効かない。
The more she is hurt, the harder she hits: up to 140 extra.|受伤越重打得越狠：最多+140。|Чем сильнее ранена, тем больнее бьёт: до +140.|傷つくほど強くなる：最大+140。
Strikes twice. The second peck does half.|攻击两次，第二次造成一半伤害。|Бьёт дважды. Второй удар вполсилы.|2回攻撃。2回目は半分のダメージ。
Sets targets on fire: 70 damage a turn for 3 turns. Ghosts and machines burn too. Rests 2 turns.|点燃目标：3回合内每回合70伤害，幽灵和机械也会着火。休息2回合。|Поджигает: 70 урона за ход, 3 хода. Призраки и машины тоже горят. Отдых 2 хода.|炎上：3ターン毎ターン70ダメージ。ゴーストとマシンも燃える。使用後2ターン休む。
Sets targets on fire: 70 damage a turn for 3 turns. Rests 2 turns.|点燃目标：3回合内每回合70伤害。休息2回合。|Поджигает: 70 урона за ход, 3 хода. Отдых 2 хода.|炎上：3ターン毎ターン70ダメージ。使用後2ターン休む。
Friends next to it take 60 less from attacks.|相邻队友受到的攻击减少60。|Друзья рядом получают на 60 меньше урона.|となりの味方が受ける攻撃を60減らす。
Slams down: half damage to every enemy around the target. Rests 1 turn.|重砸：目标周围所有敌人受一半伤害。休息1回合。|Удар оземь: половина урона всем врагам вокруг цели. Отдых 1 ход.|たたきつけ：相手のまわりの敵全員に半分のダメージ。使用後1ターン休む。
Too small to aim at. Only creatures next to it can attack it.|太小，难以瞄准。只有相邻的怪物能攻击它。|Слишком мал, чтобы целиться. Его бьют только вблизи.|小さすぎて狙えない。となりからしか攻撃できない。
The first time it is smashed, it gets up again with 40% health.|第一次被打碎后，会以40%生命站起来。|После первой гибели встаёт с 40% здоровья.|最初に倒されたとき、体力40%で復活。
Her steam goes right through and hits the enemy behind as well.|蒸汽会穿透，同时打中后面的敌人。|Пар проходит насквозь и бьёт врага позади.|蒸気がつらぬき、後ろの敵にも当たる。
Lies in wait: his first attack does 200 extra damage.|埋伏：第一次攻击额外造成200伤害。|Засада: первая атака наносит ещё 200 урона.|待ちぶせ：最初の攻撃に+200ダメージ。
Each hit takes 60 off the target's attack for good, down to 40. Rests 1 turn.|每次命中永久降低目标60攻击，最低40。休息1回合。|Каждый удар навсегда снижает атаку цели на 60, минимум 40. Отдых 1 ход.|当たるたび相手の攻撃を60下げる（最低40）。使用後1ターン休む。
Swaps places with whoever it hits. Rests 1 turn.|与击中的目标交换位置。休息1回合。|Меняется местами с тем, кого ударил. Отдых 1 ход.|当てた相手と位置を入れかえる。使用後1ターン休む。
At the start of each turn, enemies within 2 hexes take 60 damage. Rests 1 turn.|每回合开始时，2格内的敌人受60伤害。休息1回合。|В начале хода враги в 2 клетках получают 60 урона. Отдых 1 ход.|毎ターン開始時、2マス以内の敵に60ダメージ。使用後1ターン休む。
Flings every enemy next to it one hex away. The others take half damage. Rests 1 turn.|把相邻敌人都甩开一格，其他敌人受一半伤害。休息1回合。|Отбрасывает всех врагов рядом на клетку. Остальным половина урона. Отдых 1 ход.|となりの敵全員を1マス飛ばす。ほかの敵には半分のダメージ。使用後1ターン休む。
Plated: every attack on it does 40 less.|铁皮：受到的每次攻击减少40。|Броня: каждая атака слабее на 40.|鉄板：受ける攻撃を40減らす。
Heals itself by all the damage it deals.|恢复与造成伤害相同的生命。|Лечится на весь нанесённый урон.|与えたダメージをすべて回復。
The first attack on it misses.|受到的第一次攻击会落空。|Первая атака по ней промахивается.|最初の攻撃は当たらない。
Collects the bits. Gains 40 attack each time anything is smashed, six times.|收集碎片。每有单位被打碎，攻击+40，最多六次。|Собирает обломки. +40 к атаке за каждого разбитого, до шести раз.|かけらを集める。だれかが倒れるたび攻撃+40（6回まで）。
Whatever it smashes gets up on your side with 35% health.|被它打碎的敌人会以35%生命加入你这边。|Кого разобьёт, тот встаёт за вас с 35% здоровья.|倒した相手が体力35%で味方になる。
Gallops: 30 extra damage for every hex moved this turn. Next to Sir Nodsoff he climbs on: they become The Dullahan.|疾驰：本回合每移动一格，伤害+30。与掉头爵士相邻时，他会骑上来，合体为无头骑士。|Галоп: +30 урона за каждую пройденную клетку. Рядом с Сэром Безголовом он садится верхом: получается Дуллахан.|疾走：このターン動いたマスごとに+30ダメージ。首なし卿のとなりで合体し、デュラハンになる。
Next to Night Mare he climbs on: they become The Dullahan, stronger than both added up.|与梦魇马相邻时骑上去，合体为无头骑士，比两者相加更强。|Рядом с Кошмариной садится верхом: вместе они Дуллахан, сильнее обоих по отдельности.|ナイトメアのとなりで騎乗し、デュラハンに合体。2体の合計より強い。
Rider and horse as one. Charges: 40 extra damage for every hex moved this turn.|人马合一。冲锋：本回合每移动一格，伤害+40。|Всадник и конь едины. Натиск: +40 урона за каждую пройденную клетку.|人馬一体。突撃：このターン動いたマスごとに+40ダメージ。
It rings at 3:07. You never set it.|它在3:07响起。你从没设过闹钟。|Звонит в 3:07. Вы его не заводили.|3時7分に鳴る。セットしていないのに。
You lost one in the wash. It did not lose you.|你洗丢了一只。它可没丢下你。|Вы потеряли его в стирке. Он вас не потерял.|洗濯でなくした片方。むこうは忘れていない。
Whatever fell behind the sofa has been eating.|掉到沙发后面的东西一直在吃。|То, что упало за диван, всё это время ело.|ソファの裏に落ちた何かは、ずっと食べていた。
It opened indoors. All by itself.|它在屋里打开了。自己开的。|Он раскрылся в доме. Сам.|家の中で開いた。ひとりでに。
You looked through the keyhole. So did it.|你从钥匙孔往里看。它也在看。|Вы заглянули в замочную скважину. Он тоже.|鍵穴をのぞいた。むこうものぞいていた。
She only wants to hold you.|她只是想抱抱你。|Она просто хочет вас обнять.|ただ抱きしめたいだけ。
Count the shadows when it burns. One too many.|点燃它时数数影子。多了一个。|Сосчитайте тени, когда он горит. Одна лишняя.|灯したら影を数えて。ひとつ多い。
It fell out. It still wants something to chew.|它掉了，却还想嚼点什么。|Он выпал. Но жевать всё ещё хочет.|抜けた歯。まだ何かかみたい。
Nobody turned the handle.|没有人转过把手。|Никто не крутил ручку.|だれもハンドルを回していない。
It is unplugged. It is still running.|插头拔了，它还在转。|Он выключен из розетки. Он работает.|コンセントは抜いた。まだ動いている。
You are not on her list. You are on her lunch.|你不在她的名单上，你在她的菜单上。|Вас нет в её списке. Вы в её меню.|予約名簿にはない。昼食の献立にある。
The light goes off when the door shuts. He does not.|关上门灯会灭。他不会。|Дверца закрылась, свет погас. А он нет.|扉を閉めれば明かりは消える。彼は消えない。
All that hair had to belong to someone.|那些头发总得是谁的。|Все эти волосы кому-то принадлежали.|あの髪の毛はだれかのもの。
You stopped playing. He kept count.|你不再陪他玩。他一直在数日子。|Вы перестали играть. Он считал дни.|遊ばなくなった日から、彼は数えている。
It does not want the lamp. It wants your eyes.|它要的不是灯，是你的眼睛。|Ей не нужна лампа. Ей нужны ваши глаза.|ほしいのは明かりじゃない。あなたの目だ。
Pull the thread and something pulls back.|拉一下线，有东西会拉回去。|Потяните нитку, и кто-то потянет обратно.|糸を引くと、何かが引き返す。
Every pin was a wish. None were kind.|每根针都是一个愿望，没有一个善良。|Каждая булавка была желанием. Ни одного доброго.|針の数だけ願いがある。やさしい願いはない。
It has been above your bed since autumn.|从秋天起它就在你床上方。|Он над вашей кроватью с осени.|秋からずっとベッドの真上にいる。
The line was cut years ago. It is for you.|电话线多年前就断了。这通是找你的。|Линию отрезали много лет назад. Это вас.|線は何年も前に切れた。あなたに電話です。
Something in the wall is hungry.|墙里有东西饿了。|Что-то в стене проголодалось.|壁の中の何かが腹ぺこだ。
Hold still. It will only take a finger.|别动。只要一根手指。|Не двигайтесь. Нужен всего один палец.|じっとして。指1本ですむから。
Your reflection blinked first.|你的倒影先眨了眼。|Ваше отражение моргнуло первым.|鏡の中のあなたが先にまばたきした。
The lights are on. Nobody has lived there since.|灯亮着。可那之后再没人住过。|Свет горит. Но с тех пор там никто не живёт.|明かりはついている。あれ以来だれも住んでいない。
Keep your feet under the blanket.|把脚收进被子里。|Держите ноги под одеялом.|足は毛布から出さないで。
Who keeps winding it?|是谁一直在给它上发条？|Кто его всё время заводит?|だれがネジを巻いている？
You would not eat it. Now it is its turn.|你不肯吃它。现在轮到它了。|Вы её не съели. Теперь её очередь.|あなたは食べなかった。今度はあちらの番。
There is nobody under the sheet.|床单下面没有人。|Под простынёй никого нет.|シーツの下にはだれもいない。
She has moved since you last looked.|你上次看过之后，她动过了。|Она сдвинулась с тех пор, как вы смотрели.|さっき見たときと場所がちがう。
It strikes thirteen, then it comes out.|敲响十三下，它就出来了。|Бьёт тринадцать, и она выходит.|13回鳴ると、出てくる。
You smell burning. The kitchen is empty.|你闻到焦味。厨房里没有人。|Пахнет горелым. На кухне никого.|こげくさい。台所にはだれもいない。
Do not reach in for what you dropped.|掉进去的东西，别伸手去捡。|Не лезьте за тем, что уронили.|落としたものに手をのばさないで。
It plays when the house is asleep.|全家睡着时，它就会响。|Он играет, когда дом спит.|家じゅうが眠ると鳴りだす。
It was smaller yesterday.|昨天它还没这么大。|Вчера он был меньше.|昨日はもっと小さかった。
You flushed him. He swam back.|你把他冲走了。他又游回来了。|Вы его смыли. Он приплыл обратно.|流したはずが、泳いで帰ってきた。
That is not steam. That is a scream.|那不是蒸汽声，是尖叫。|Это не пар. Это крик.|それは蒸気じゃない。悲鳴だ。
In the dark it was only a coat.|黑暗里，它只是一件外套。|В темноте это было просто пальто.|暗闇では、ただのコートだった。
The channel does not exist. It knows your name.|这个频道不存在。它知道你的名字。|Такого канала нет. Он знает ваше имя.|存在しないチャンネルが、あなたの名前を知っている。
He pulled something out. It did not go back in.|他掏出了什么东西。它没有回去。|Он что-то вытащил. Обратно оно не влезло.|何かを取り出した。それはもう戻らなかった。
Nobody built him. He was just there at dawn.|没有人堆过他。天亮时他就在那里。|Его никто не лепил. Он просто появился на рассвете.|だれも作っていない。夜明けにはそこにいた。
Look into the drum and you will hear the sea.|往滚筒里看，你会听见海声。|Загляните в барабан и услышите море.|ドラムをのぞくと海の音がする。
He guards the toy box. Ask what is in it.|他守着玩具箱。问问里面是什么。|Он сторожит ящик с игрушками. Спросите, что в нём.|おもちゃ箱の番人。中身を聞いてごらん。
It swallowed the frog in your throat.|它吞掉了你喉咙里的青蛙。|Она проглотила ком в вашем горле.|あなたののどのカエルをのみこんだ。
Grandpa sleeps. His teeth do not.|爷爷睡了，他的牙没睡。|Дедушка спит. Его зубы нет.|おじいちゃんは眠る。入れ歯は眠らない。
She has used eight.|她已经用掉八条了。|Восемь уже потрачено.|もう八つ使った。
It is building something out of your things.|它在用你的东西造什么。|Он что-то строит из ваших вещей.|あなたの持ち物で何かを作っている。
It was in the sink. Then it was in the bath.|它先在水槽里，后来到了浴缸里。|Она была в раковине. Потом в ванне.|流しにいた。次はおふろにいた。
The string was cut. It came back lower.|线断了。它飞得更低，回来了。|Нить оборвали. Он вернулся, только ниже.|糸は切った。もっと低く飛んで帰ってきた。
The gas is off. The flame is watching.|煤气关了。火苗还在看着。|Газ выключен. Огонёк смотрит.|ガスは止めた。炎が見ている。
It hangs over the door and waits for you to leave.|它挂在门上，等你出门。|Висит над дверью и ждёт, когда вы выйдете.|ドアの上で、あなたが出てくるのを待っている。
Dig it up and it will follow you home.|把它挖出来，它就会跟你回家。|Выкопайте его, и он пойдёт за вами домой.|掘り出すと、家までついてくる。
You hear hooves stop under your window.|你听见马蹄声停在窗下。|Стук копыт затих под вашим окном.|ひづめの音が窓の下で止まった。
He is looking for his head. He is holding it.|他在找自己的头。头就在他手里。|Он ищет свою голову. Он её держит.|自分の首をさがしている。手に持っているのに。`;
  const TONGUES = [['en', 'English'], ['zh', '中文'], ['ru', 'Русский'], ['ja', '日本語']];
  const flat = s => s.replace(/\u2019/g, "'").replace(/\s+/g, ' ').trim(), exact = new Map(), shapes = [];
  for (const row of TEXT.trim().split('\n')) {
    const [en, ...out] = row.split('|'), kinds = [...en.matchAll(/\{([ns])\}/g)].map(m => m[1]);
    if (!kinds.length) exact.set(en, out);
    else shapes.push([new RegExp('^' + en.replace(/[.*+?^$()[\]\\]/g, '\\$&').replace(/\{n\}/g, '([\\d.,]+)').replace(/\{s\}/g, '(.+?)') + '$'), out]);
  }
  let at = 0, memo = new Map(), eye = null;
  // English in, the player's language out. Words without a line come back as they were.
  function tr(text) {
    if (!at || !/[A-Za-z]/.test(text)) return text; let r = memo.get(text); if (r !== undefined) return r;
    const key = flat(text), hit = exact.get(key), pad = text.match(/^\s*|\s*$/g);
    if (hit) r = hit[at - 1]; else { r = null; for (const [re, out] of shapes) { const m = re.exec(key); if (m) { r = out[at - 1].replace(/\{(\d)\}/g, (_, i) => tr(m[+i + 1])); break; } } }
    r = r === null ? text : (/^\s/.test(text) ? ' ' : '') + r + (/\s$/.test(text) ? ' ' : ''); if (memo.size > 3000) memo.clear(); memo.set(text, r); return r;
  }
  // The screen itself: every text that appears is translated before it is painted. The English is remembered, for switching back.
  const was = new WeakMap(), ATTR = ['placeholder', 'aria-label', 'title'], RAW = 'script, style, output, input, [data-raw]';
  function word(n) { const o = was.get(n); if (o && n.data === o[1]) return; const src = n.data, out = n.parentElement && n.parentElement.closest(RAW) ? src : tr(src); was.set(n, [src, out]); if (out !== src) n.data = out; }
  function tags(el) { for (const a of ATTR) if (el.hasAttribute(a)) { const m = was.get(el) || {}, v = el.getAttribute(a); if (m[a] && m[a][1] === v) continue; const out = tr(v); m[a] = [v, out]; was.set(el, m); if (out !== v) el.setAttribute(a, out); } }
  function walk(top) {
    if (top.nodeType === 3) return word(top); if (top.nodeType !== 1) return; tags(top); top.querySelectorAll('[placeholder], [aria-label], [title]').forEach(tags);
    const w = document.createTreeWalker(top, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) word(n);
  }
  function undo(top) {
    const w = document.createTreeWalker(top, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const o = was.get(n); if (o && n.data === o[1]) n.data = o[0]; was.delete(n); }
    top.querySelectorAll('[placeholder], [aria-label], [title]').forEach(el => { const m = was.get(el); if (m) for (const a in m) if (el.getAttribute(a) === m[a][1]) el.setAttribute(a, m[a][0]); was.delete(el); });
  }
  function use(code) {
    const i = Math.max(0, TONGUES.findIndex(t => t[0] === code)); if (eye) { eye.disconnect(); undo(document.body); }
    at = i; memo.clear(); document.documentElement.lang = ['en', 'zh-CN', 'ru', 'ja'][i]; if (!i) return;
    walk(document.body); eye = eye || new MutationObserver(l => { for (const m of l) if (m.type === 'characterData') word(m.target); else m.addedNodes.forEach(n => n.isConnected && walk(n)); });
    eye.observe(document.body, { childList: true, characterData: true, subtree: true });
  }
  // Builda knows the player's language ('zh', 'es-419'); a plain page asks the browser. No match: English.
  const guess = () => { let own; try { own = Builda.runtime.language(); } catch { own = ''; } for (const l of own ? [own] : navigator.languages || [navigator.language || '']) { const c = String(l).slice(0, 2).toLowerCase(); if (TONGUES.some(t => t[0] === c)) return c; } return 'en'; };
  root.Lang = { TONGUES, tr, use, guess, now: () => TONGUES[at][0], rows: TEXT.trim().split('\n') };
})(typeof window === 'undefined' ? globalThis : window);

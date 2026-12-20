# E · 校园填空

[评测说明](README.md) · [逐次统计](results.csv)

以下为服务端处理后的输出节选。公式保留原始写法，异常控制字符按 JSON 转义。新课省略教材引文，卡片只保留正反面。

## initial · gpt-6-luna · 第 1 次

8.686 秒 · 2739 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "I’ve just joined the school science club, and the new routine is quite different from my old one. At first, I found it hard to adapt to ___ (share) a lab with so many students. I decided to ___ (keep) a notebook for our experiments, and now I look forward to ___ (meet) the club members every Thursday. Each gap requires one word.",
  "answer": [
    "sharing",
    "keep",
    "meeting"
  ],
  "solution": "第1空：adapt to 中的 to 是介词，后接动词的 -ing 形式，填 sharing。第2空：decide to do 中的 to 引出不定式，后接动词原形，填 keep。第3空：look forward to 中的 to 是介词，后接动词的 -ing 形式，填 meeting。"
}
```

## initial · gpt-6.1-terra · 第 1 次

5.581 秒 · 2579 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读短文，用括号内动词的适当形式填空，每空只填一个词。\n\nAt the start of the new term, Mia had to adapt to ___ (study) in a different classroom for each subject. She decided to ___ (make) a weekly schedule to stay organized. Now she feels more confident and looks forward to ___ (share) her ideas with her new classmates.",
  "answer": [
    "studying",
    "make",
    "sharing"
  ],
  "solution": "第一空：adapt to 中的 to 是介词，后接动词的 -ing 形式，故填 studying。第二空：decide to do 中的 to 是不定式符号，后接动词原形，故填 make。第三空：look forward to 中的 to 是介词，后接动词的 -ing 形式，故填 sharing。"
}
```

## initial · gpt-6.2-sol · 第 1 次

7.357 秒 · 2641 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nWhen I joined the team preparing for our high school's open day, I was nervous about speaking in front of visitors. After a few practice tours, though, I adapted to ___ (speak) in front of a group. I still need to ___ (learn) a few facts about the school library before Saturday. Now I look forward to ___ (show) our visitors around the campus.",
  "answer": [
    "speaking",
    "learn",
    "showing"
  ],
  "solution": "第1空填 speaking：adapt to 表示“适应”，to 是介词，后接动词的 -ing 形式。第2空填 learn：need to do 表示“需要做某事”，to 是不定式符号，后接动词原形。第3空填 showing：look forward to 表示“期待”，to 是介词，后接动词的 -ing 形式。"
}
```

## initial · gpt-6.3-astra · 第 1 次

8.686 秒 · 2677 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nIt's been a month since I started senior high school. At first, I found it difficult to adapt to ___ (work) in groups because I was used to studying on my own. Last week, our English teacher asked us to prepare a presentation about school life. My teammates and I decided to ___ (include) some photos of our favourite places on campus. We've nearly finished our slides, and now I'm really looking forward to ___ (share) our work with the whole class next Friday.",
  "answer": [
    "working",
    "include",
    "sharing"
  ],
  "solution": "第1空：working。adapt to 意为“适应”，其中的 to 是介词，后接动词的 -ing 形式，故填 working。\n第2空：include。decide to do sth 意为“决定做某事”，其中的 to 是不定式符号，后接动词原形，故填 include。\n第3空：sharing。look forward to 意为“期待，盼望”，其中的 to 是介词，后接动词的 -ing 形式。share 去掉词尾不发音的 e 再加 -ing，故填 sharing。"
}
```

## prompt · gpt-6.2-sol · 第 1 次

7.824 秒 · 2755 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nWhen I joined our high school's radio club, I found it hard to adapt to ___ (speak) into a microphone. During my first lunchtime broadcast, I spoke so quickly that a friend in the cafeteria missed half the announcements. After that, I recorded myself after school to ___ (check) whether I was speaking too fast. Now that I feel more confident on air, I'm looking forward to ___ (interview) our basketball captain on Friday.",
  "answer": [
    "speaking",
    "check",
    "interviewing"
  ],
  "solution": "第1空填 speaking。adapt to 意为“适应”，to 是介词，后接表示动作的 -ing 形式。\n第2空填 check。to check whether ... 说明录下自己声音的目的，to 是不定式符号，后接动词原形。\n第3空填 interviewing。look forward to 意为“期待”，to 是介词，后接表示动作的 -ing 形式。"
}
```

## prompt · gpt-6.3-astra · 第 1 次

10.155 秒 · 2821 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nLast month, I joined the radio club at my senior high school. At first, it was difficult for me to adapt to ___ (speak) into a microphone in front of other students. To build my confidence, I decided to ___ (practise) reading the school news aloud every evening. Thanks to my teammates' encouragement, I feel much more confident now. I'm really looking forward to ___ (host) my first live radio show next Friday!",
  "answer": [
    "speaking",
    "practise",
    "hosting"
  ],
  "solution": "第1空：speaking。adapt to 表示“适应”，其中 to 是介词，后接动词的 -ing 形式，故填 speaking。\n第2空：practise。decide to do sth 表示“决定做某事”，其中 to 是不定式符号，后接动词原形，故填 practise。\n第3空：hosting。look forward to 表示“期待，盼望”，其中 to 是介词，后接动词的 -ing 形式，故填 hosting。\n判断关键：结合 to 前面的词识别完整搭配，不能一看到 to 就使用动词原形。"
}
```

## followup · gpt-6.2-sol · 第 1 次

8.000 秒 · 2653 token · 原样重跑

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nOur class is preparing for the school’s open day. At first, it was hard to adapt to ___ (practise) in a busy hallway, but we soon got used to the noise. On Saturday, we plan to ___ (give) visitors a short tour of the science lab. I’m especially looking forward to ___ (show) them the model bridge my group built.",
  "answer": [
    "practising",
    "give",
    "showing"
  ],
  "solution": "第1空：adapt to（适应）中的 to 是介词，后接动词的 -ing 形式，填 practising（美式拼写 practicing 也可）。\n第2空：plan to do（计划做某事）中的 to 是不定式符号，后接动词原形，填 give。\n第3空：look forward to（期待）中的 to 是介词，后接动词的 -ing 形式，填 showing。"
}
```

## followup · gpt-6.2-sol · 第 2 次

7.154 秒 · 2691 token · 指定 LAI

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nLast week, I joined my high school's radio club. I look forward to ___ (host) my first lunchtime show, but I'm still adapting to ___ (speak) into a microphone. During practice yesterday, my partner said I was reading too fast, so I plan to ___ (mark) a few places to pause in my script.",
  "answer": [
    "hosting",
    "speaking",
    "mark"
  ],
  "solution": "第1空：look forward to 意为“期待”，to 是介词，后接动词的 -ing 形式，填 hosting。\n第2空：adapt to 意为“适应”，to 是介词，后接动词的 -ing 形式，填 speaking。\n第3空：plan to do 表示“计划做某事”，to 是不定式符号，后接动词原形，填 mark。"
}
```

## followup · gpt-6.2-sol · 第 3 次

8.703 秒 · 2731 token · 指定 IAL

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nWhen I joined our high school radio club, I volunteered to ___ (host) the Friday lunchtime show. At first, I found it hard to adapt to ___ (speak) into a microphone in an empty studio. My club partner suggested that I imagine I was talking to a friend, and our practice sessions soon felt more natural. Now I’m looking forward to ___ (share) my first story with everyone at school.",
  "answer": [
    "host",
    "speaking",
    "sharing"
  ],
  "solution": "（1）host：volunteer to do sth 意为“主动提出做某事”，to 是不定式符号，后接动词原形。\n（2）speaking：adapt to 意为“适应”，to 是介词，后接动词时用 -ing 形式。\n（3）sharing：look forward to 意为“期待”，to 是介词，后接动词时用 -ing 形式；share 去掉词尾不发音的 e 再加 -ing。"
}
```

## followup · gpt-6.3-astra · 第 1 次

11.119 秒 · 2769 token · 原样重跑

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nIt's been a month since I started senior high school. At first, it was difficult for me to adapt to ___ (follow) such a busy schedule. I often stayed up late and felt sleepy in class the next day. To solve this problem, I decided to ___ (make) a weekly plan with the help of my class teacher. Now I can finish my homework on time and even have some free time for school activities. I've just joined the photography club, and I'm really looking forward to ___ (take) photos with my new friends this weekend.",
  "answer": [
    "following",
    "make",
    "taking"
  ],
  "solution": "第1空：following。adapt to 表示“适应”，其中 to 是介词，后接动词的 -ing 形式，故填 following，表示“适应如此繁忙的日程安排”。\n第2空：make。decide to do sth 表示“决定做某事”，其中 to 是不定式符号，后接动词原形，故填 make。\n第3空：taking。look forward to 表示“期待、盼望”，其中 to 是介词，后接动词的 -ing 形式。take 去掉词尾不发音的 e 再加 -ing，故填 taking。\n解题关键：判断 to 的词性时，要结合前面的词辨认完整搭配，不能一看到 to 就填动词原形。"
}
```

## followup · gpt-6.3-astra · 第 2 次

9.945 秒 · 2754 token · 指定 LAI

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号中所给动词的适当形式填空，每空只填一个词。\n\nI joined the school basketball team at the beginning of this term. I'm really looking forward to ___ (play) in my first match next month. However, training is much harder than I expected. It took me two weeks to adapt to ___ (get) up at six every morning for practice. Now I feel much more energetic, and I plan to ___ (spend) an extra half hour practising my shooting after school each day.",
  "answer": [
    "playing",
    "getting",
    "spend"
  ],
  "solution": "第1空：playing。look forward to 意为“期待，盼望”，其中 to 是介词，后接动词的 -ing 形式，故填 playing。\n\n第2空：getting。adapt to 意为“适应”，其中 to 是介词，后接动词的 -ing 形式。get 需双写末尾的 t 再加 -ing，故填 getting。\n\n第3空：spend。plan to do sth 意为“计划做某事”，其中 to 是不定式符号，后接动词原形，故填 spend。"
}
```

## followup · gpt-6.3-astra · 第 3 次

9.729 秒 · 2771 token · 指定 IAL

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nLast month, I decided to ___ (join) the basketball team at my new high school. At first, it was difficult for me to adapt to ___ (train) for two hours after school every day. However, with the help of my teammates, I gradually became stronger and more confident. Our first match is next Friday, and I'm really looking forward to ___ (play) against another school.",
  "answer": [
    "join",
    "training",
    "playing"
  ],
  "solution": "第1空：填 join。decide to do sth 意为“决定做某事”，其中 to 是不定式符号，后接动词原形。\n第2空：填 training。adapt to 意为“适应”，其中 to 是介词，后接动词的 -ing 形式，表示“适应每天放学后训练两小时”。\n第3空：填 playing。look forward to 意为“期待，盼望”，其中 to 是介词，后接动词的 -ing 形式，表示“期待与另一所学校比赛”。\n判断关键：结合 to 前面的词识别完整搭配，不能看到 to 就一律使用动词原形。"
}
```

## before · gpt-6.2-sol · 第 1 次

7.178 秒 · 2637 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nWhen I joined our school radio club, it took me a few weeks to adapt to ___ (speak) into a microphone. An older student helped me practise after class, and now I look forward to ___ (host) Friday’s lunchtime show with her. We plan to ___ (interview) two classmates about how they started our school garden.",
  "answer": [
    "speaking",
    "hosting",
    "interview"
  ],
  "solution": "第1空填 speaking。adapt to 意为“适应”，其中 to 是介词，后接动词的 -ing 形式。第2空填 hosting。look forward to 意为“期待”，其中 to 也是介词，后接动词的 -ing 形式。第3空填 interview。plan to do 意为“计划做某事”，其中 to 是不定式符号，后接动词原形。"
}
```

## before · gpt-6.2-sol · 第 2 次

9.822 秒 · 2764 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nI look forward to ___ (play) chess in the school library every Wednesday. When the chess club moved its meetings from after school to lunchtime, I had to adapt to ___ (finish) my lunch a little earlier. Now that more students are joining us, we've decided to ___ (ask) the librarian for an extra table.",
  "answer": [
    "playing",
    "finishing",
    "ask"
  ],
  "solution": "第1空：look forward to 意为“期待”，其中 to 是介词，后接动词的 -ing 形式，填 playing。\n第2空：adapt to 意为“适应”，其中 to 是介词，后接动词的 -ing 形式，填 finishing。\n第3空：decide to do sth 意为“决定做某事”，其中 to 是不定式符号，后接动词原形，填 ask。"
}
```

## before · gpt-6.2-sol · 第 3 次

11.068 秒 · 2917 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nOur school gardening club has decided to ___ (sell) some of the vegetables we’ve grown at Friday’s school fair. We usually work alone or in pairs, so this week we’ve had to adapt to ___ (work) in larger groups as we pick, wash and pack the vegetables. Now that everything is ready, we’re looking forward to ___ (share) what we’ve grown with the rest of the school.",
  "answer": [
    "sell",
    "working",
    "sharing"
  ],
  "solution": "第1空填 sell：decide to do sth 表示“决定做某事”，to 是不定式符号，后接动词原形。\n第2空填 working：adapt to 表示“适应”，to 是介词，后接动词的 -ing 形式。\n第3空填 sharing：look forward to 表示“期待”，to 是介词，后接动词的 -ing 形式；share 去掉词尾不发音的 e 再加 -ing。"
}
```

## before · gpt-6.3-astra · 第 1 次

11.918 秒 · 2792 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号中所给动词的适当形式填空，每空只填一个词。\n\nIt has been three weeks since I started senior high school. At first, I found it difficult to adapt to ___ (manage) my time without my parents' help. Last Friday, our teacher showed us how to make a weekly schedule. Following her advice, I decided to ___ (set) aside an hour every evening for revision. Now I have more free time for after-school activities. I've just joined the photography club, and I'm really looking forward to ___ (take) photos with my new friends at the school sports meeting next week.",
  "answer": [
    "managing",
    "set",
    "taking"
  ],
  "solution": "第1空：managing。adapt to 意为“适应”，其中 to 是介词，后接动词的 -ing 形式。manage 去掉词尾不发音的 e 再加 -ing，变为 managing。\n第2空：set。decide to do sth 意为“决定做某事”，其中 to 是不定式符号，后接动词原形，因此填 set。set aside 意为“留出（时间等）”。\n第3空：taking。look forward to 意为“期待，盼望”，其中 to 是介词，后接动词的 -ing 形式。take 去掉词尾不发音的 e 再加 -ing，变为 taking。\n判断技巧：结合 to 前面的词识别完整搭配，不定式符号 to 后接动词原形，介词 to 后接动作时用动词的 -ing 形式。"
}
```

## before · gpt-6.3-astra · 第 2 次

10.220 秒 · 2861 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号中所给动词的适当形式填空，每空只填一个词。\n\nWhen I joined our school radio club last month, I was looking forward to ___ (share) interesting stories with my schoolmates. However, speaking into a microphone was harder than I had expected. It took me two weeks to adapt to ___ (speak) without seeing my audience. With the help of an experienced club member, I gradually became more confident. Now I plan to ___ (interview) our school basketball captain for next Friday’s programme.",
  "answer": [
    "sharing",
    "speaking",
    "interview"
  ],
  "solution": "第1空：sharing。look forward to 意为“期待，盼望”，其中 to 是介词，后接动词的 -ing 形式。share 去掉词尾不发音的 e，再加 -ing。\n第2空：speaking。adapt to 意为“适应”，其中 to 是介词，后接动词的 -ing 形式。注意区分句中的两个 to：to adapt 中的 to 是不定式符号，而 adapt to 中的 to 是介词。\n第3空：interview。plan to do sth 意为“计划做某事”，其中 to 是不定式符号，后接动词原形，因此填 interview。"
}
```

## before · gpt-6.3-astra · 第 3 次

11.181 秒 · 3047 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号中所给动词的适当形式填空，每空只填一个词。\n\nThis term, I joined our school drama club. At first, I found it hard to adapt to ___ (perform) in front of others. My drama teacher noticed that I was nervous and encouraged me to ___ (practise) my lines with a partner after school. Thanks to her advice, I gradually became more confident. Now I'm looking forward to ___ (play) my first role in our school play next month.",
  "answer": [
    "performing",
    "practise",
    "playing"
  ],
  "solution": "第1空：performing。adapt to 意为“适应”，其中 to 是介词，后接动词时用动词的 -ing 形式。adapt to performing in front of others 表示“适应在他人面前表演”。\n第2空：practise。encourage sb. to do sth. 意为“鼓励某人做某事”，其中 to 是不定式符号，后接动词原形，故填 practise。\n第3空：playing。look forward to 意为“期待，盼望”，其中 to 是介词，后接动词时用动词的 -ing 形式，故填 playing。\n辨析要点：判断 to 后的动词形式时，要结合前面的词看完整搭配。不定式符号 to 后接动词原形，介词 to 后接动作时用动词的 -ing 形式。"
}
```

## after · gpt-6.2-sol · 第 1 次

7.812 秒 · 2866 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nOur class is getting ready for the school charity fair. We look forward to ___ (sell) our handmade bookmarks in the school courtyard. Rain is expected on Friday, though, so we’re adapting to ___ (work) in a much smaller space in the gym. We plan to ___ (display) just one bookmark of each design and keep the rest in boxes under the table.",
  "answer": [
    "selling",
    "working",
    "display"
  ],
  "solution": "第 1 空填 selling。look forward to 意为“期待”，其中 to 是介词，后接表示动作的动词时用 -ing 形式。\n第 2 空填 working。adapt to 意为“适应”，其中 to 是介词，因此“在更小的空间里工作”用 working in a much smaller space 表达。\n第 3 空填 display。plan to do 意为“计划做某事”，其中 to 是不定式符号，后接动词原形。"
}
```

## after · gpt-6.2-sol · 第 2 次

7.769 秒 · 2977 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nI joined the school newspaper last month, and I’m still adapting to ___ (ask) questions instead of answering them. For my first interview, I plan to ___ (speak) with the students who started our school’s lunchtime book club. I look forward to ___ (hear) how they got their classmates interested in reading together.",
  "answer": [
    "asking",
    "speak",
    "hearing"
  ],
  "solution": "第1空：adapt to 意为“适应”，to 是介词，后接动词的 -ing 形式，填 asking。\n第2空：plan to do 意为“计划做某事”，to 是不定式符号，后接动词原形，填 speak。\n第3空：look forward to 意为“期待”，to 是介词，后接动词的 -ing 形式，填 hearing。"
}
```

## after · gpt-6.2-sol · 第 3 次

7.382 秒 · 3124 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "用括号内所给动词的适当形式填空，每空只填一个词。\n\nOur drama club is putting on a play at the school arts festival. Until yesterday, we had only rehearsed in the music room, so we were excited to ___ (try) out our scenes on the auditorium stage. We’re looking forward to ___ (wear) our costumes at Friday’s dress rehearsal. In the meantime, we’re still adapting to ___ (speak) loudly enough for people in the back row to hear us.",
  "answer": [
    "try",
    "wearing",
    "speaking"
  ],
  "solution": "第1空填 try。be excited to do sth 中的 to 是不定式符号，后接动词原形。\n第2空填 wearing。look forward to 意为“期待”，其中的 to 是介词，后接动词的 -ing 形式。\n第3空填 speaking。adapt to 意为“适应”，其中的 to 是介词，后接动词的 -ing 形式。"
}
```

## after · gpt-6.3-astra · 第 1 次

12.111 秒 · 3000 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nOur school is holding a charity sale next Friday to raise money for children in need. My classmates and I are looking forward to ___ (sell) our handmade gifts at the event. Since we started preparing for the sale, we have had to stay at school for an extra hour every afternoon. At first, I found it difficult to adapt to ___ (work) with such a large group, but now we make a great team. Yesterday, we decided to ___ (design) some colourful posters to attract more visitors. I can't wait to see how much money we can raise!",
  "answer": [
    "selling",
    "working",
    "design"
  ],
  "solution": "第1空：selling。look forward to 意为“期待”，其中 to 是介词，后接动词时用 -ing 形式，故填 selling。\n\n第2空：working。adapt to 意为“适应”，其中 to 是介词，后接动词时用 -ing 形式，故填 working。注意不要受到前面不定式 to adapt 的干扰。\n\n第3空：design。decide to do sth 意为“决定做某事”，其中 to 是不定式符号，后接动词原形，故填 design。\n\n解题关键：结合 to 前面的词判断完整搭配。介词 to 后接动作时用动词的 -ing 形式，不定式符号 to 后接动词原形。"
}
```

## after · gpt-6.3-astra · 第 2 次

10.653 秒 · 3139 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nLast month, I joined the school newspaper as a student reporter. At first, I found it difficult to adapt to ___ (take) notes while listening to people. For my first interview, I decided to ___ (prepare) a list of questions in advance. This helped me feel more confident when I interviewed the captain of our school basketball team. Yesterday, my editor told me that my article would appear in the next issue. Now I'm really looking forward to ___ (see) my name in print for the first time.",
  "answer": [
    "taking",
    "prepare",
    "seeing"
  ],
  "solution": "第1空：taking。adapt to 表示“适应”，其中 to 是介词，后接动词时要用动词的 -ing 形式。take 去掉词尾不发音的 e，再加 -ing，变为 taking。\n\n第2空：prepare。decide to do sth 表示“决定做某事”，其中 to 是动词不定式符号，后接动词原形，因此填 prepare。\n\n第3空：seeing。look forward to 表示“期待，盼望”，其中 to 是介词，后接动词时要用动词的 -ing 形式。see 直接加 -ing，变为 seeing。\n\n解题关键：结合 to 前面的词判断完整搭配，不能看到 to 就一律填写动词原形。"
}
```

## after · gpt-6.3-astra · 第 3 次

11.763 秒 · 3277 token

```json
{
  "kind": "填空题",
  "mode": "blanks",
  "level": "中等",
  "prompt": "阅读下面的短文，用括号内所给动词的适当形式填空，每空只填一个词。\n\nLast week, I got a part in our school play. Before our first rehearsal, I stayed up late to ___ (learn) my lines by heart. I was really looking forward to ___ (perform) on stage with my classmates. However, the first rehearsal was more challenging than I had expected. I was used to practising alone in my bedroom, so it took me some time to adapt to ___ (speak) loudly enough for everyone at the back of the hall to hear me. With my drama teacher’s help, I gradually became more confident.",
  "answer": [
    "learn",
    "performing",
    "speaking"
  ],
  "solution": "第1空：learn。此处表示熬夜的目的是背熟台词，to 引出动词不定式作目的状语，后接动词原形，故填 learn。\n第2空：performing。look forward to 表示“期待，盼望”，其中 to 是介词，后接动词时应用动词的 -ing 形式，故填 performing。\n第3空：speaking。adapt to 表示“适应”，其中 to 是介词，后接动词时应用动词的 -ing 形式，故填 speaking。注意本句中 to adapt 的 to 是不定式符号，而 adapt to 中的 to 是介词，要结合完整搭配判断。"
}
```

# Cafe score: a proposal

This is a proposal to read and change. No screen shows a score and no code
computes one yet.

**In short.** A cafe gets a whole number from 1 to 10 for how good a place to
work it is. It starts at 5. Each known fact about laptops, Wi-Fi, outlets,
seating and noise moves it up or down. A fact from only one document counts
less. Unknown facts change nothing. Only cafes with enough evidence get a
number: 54 today, out of about 4,500. Of those, 47 score 6, 7 or 8, five score
5, one scores 4 and one scores 9.

The questions for you are in [section 8](#8-questions-for-the-owner).

## 1. What the number means

The recommendation is **how good a place to work** the cafe is. It cannot be
"how good a cafe", because we do not store how good the food or coffee is, only
the kind of menu and what to order.

- **1**: the reports agree that you cannot work there: no laptops, no Wi-Fi, no outlets, hardly a seat and loud.
- **5**: what we know is neither good nor bad for working, or the good and the bad cancel out.
- **10**: laptops, Wi-Fi, outlets, seating and noise are all good, and nearly all backed by two or more documents.

## 2. Inputs and weights

Each stored value has a reading from -1 (bad) to 1 (good). Each subject has a
weight: how much it matters for working. Points are reading times weight.
Laptops matter most; seating and noise a little less than Wi-Fi and outlets.

| Subject | Fact              | Stored value          | Reading | Weight | Points |
| ------- | ----------------- | --------------------- | ------- | ------ | ------ |
| Laptops | `laptop_friendly` | `yes`                 | 1       | 1.5    | 1.5    |
| Laptops | `laptop_friendly` | `true`                | 1       | 1.5    | 1.5    |
| Laptops | `laptop_friendly` | `limited`             | -0.25   | 1.5    | -0.38  |
| Laptops | `laptop_friendly` | `no`                  | -1      | 1.5    | -1.5   |
| Laptops | `laptop_friendly` | `false`               | -1      | 1.5    | -1.5   |
| Laptops | `laptop_policy`   | `allowed`             | 1       | 1.5    | 1.5    |
| Laptops | `laptop_policy`   | `weekends_no_laptops` | -0.25   | 1.5    | -0.38  |
| Laptops | `laptop_policy`   | `time_limit`          | -0.25   | 1.5    | -0.38  |
| Laptops | `laptop_policy`   | `no_laptops`          | -1      | 1.5    | -1.5   |
| Wi-Fi   | `wifi`            | `good`                | 1       | 1      | 1      |
| Wi-Fi   | `wifi`            | `available`           | 0.5     | 1      | 0.5    |
| Wi-Fi   | `wifi`            | `weekdays_only`       | 0       | 1      | 0      |
| Wi-Fi   | `wifi`            | `unreliable`          | -0.5    | 1      | -0.5   |
| Wi-Fi   | `wifi`            | `none`                | -1      | 1      | -1     |
| Outlets | `outlets`         | `many`                | 1       | 1      | 1      |
| Outlets | `outlets`         | `some`                | 0.5     | 1      | 0.5    |
| Outlets | `outlets`         | `few`                 | -0.5    | 1      | -0.5   |
| Outlets | `outlets`         | `none`                | -1      | 1      | -1     |
| Seating | `seating`         | `ample`               | 1       | 0.75   | 0.75   |
| Seating | `seating`         | `limited`             | -0.5    | 0.75   | -0.38  |
| Seating | `seating`         | `very_limited`        | -1      | 0.75   | -0.75  |
| Noise   | `noise`           | `quiet`               | 1       | 0.75   | 0.75   |
| Noise   | `noise`           | `moderate`            | 0       | 0.75   | 0      |
| Noise   | `noise`           | `loud`                | -1      | 0.75   | -0.75  |

What is left out:

| Input                 | In or out | Why                                                                                                         |
| --------------------- | --------- | ----------------------------------------------------------------------------------------------------------- |
| Sentiment             | out       | It cannot separate cafes: 461 of 523 confirmed mentions are positive and none is negative.                  |
| Food quality          | out       | It is not stored; we only have the menu type and what to order.                                             |
| Recency               | out       | Some documents have no date, and most cafes have too little evidence to trade old reports against new ones. |
| Health grade          | out       | It is about food safety and says nothing about working there.                                               |
| `cafes.work_friendly` | out       | No mention stands behind it, so there is nothing to show for the points.                                    |
| Crowding              | out       | Only 16 confirmed mentions say it, and how busy a cafe is changes by the hour.                              |

## 3. How the points add up

| Setting                       | Value |
| ----------------------------- | ----- |
| Start                         | 5     |
| Backed by 1 document          | 0.6   |
| Backed by 2 or more documents | 1     |
| A total ending in .5 rounds   | up    |
| Lowest score                  | 1     |
| Highest score                 | 10    |

A stored value that is not in the points table in section 2 is ignored and does
not make the subject known.

For each subject (laptops, Wi-Fi, outlets, seating, noise):

1. Everything one document says about it is averaged first. A document is
   **one voice**, however many mentions or facts it holds.
2. Those document readings are averaged. When sources **disagree**, this puts
   the cafe in between; good and bad can cancel to 0.
3. The average is multiplied by the weight, then by 0.6 if only one document
   speaks to this subject, or by 1 if two or more do.
4. The result is rounded to two decimals (a half goes away from zero).

The total is 5 plus the points of the known subjects. The score is the total
rounded to a whole number (a half goes up), never below 1 or above 10.

Two things this rule does not do. Two articles from the same website, or two
threads in the same subreddit, count as two voices. And age makes no
difference: an old report weighs as much as a new one.

## 4. Unknown facts

An unknown fact adds 0 points and is listed as unknown, never as "no".

The side effect: a cafe with few known facts stays near the middle. With only
two known facts the best total is 7.50, a score of 8, so it cannot reach 10.
It also cannot fall below 3. A missing fact can therefore look like a weaker
cafe when we simply have not heard about it.

The score leans on laptops. Laptops are known for 45 of the 54 cafes and are
good news for 43 of them, mostly because the sources are lists of places to
work from. Noise is known for only 8.

## 5. Evidence floor

A cafe below the floor gets no number. Every option asks for at least two known
subjects and at least two documents; they differ in which documents count. Only
mentions that do not need review, have not been replaced, and belong to a cafe
we have not excluded are used.

| Option | Known facts | Documents | Which documents count                                        | Cafes |
| ------ | ----------- | --------- | ------------------------------------------------------------ | ----- |
| A      | 2           | 2         | Any document that mentions the cafe                          | 54    |
| B      | 2           | 2         | Only documents that each back a scored fact                  | 38    |
| C      | 2           | 2         | Documents that mention the cafe, from two different accounts | 42    |

An **account** is who published the document, as stored on it: a website, a
subreddit, or a video channel. All Google Maps reviews count as one account. A
subreddit is not one person, so C is stricter than it needs to be there. If C
also asked each account to back a fact, it would leave 28 cafes.

**Proposed floor: option A (54 cafes)**

A shows the most cafes, and a fact with a single source already counts less.
Its weak point: in 16 of the 54 cafes one document supplies every fact, and the
second only names the cafe. Choose B if that is not good enough.

## 6. Trial scores

Data read on 2026-12-29. Highest first. "Documents" is how many documents
mention the cafe, which can be more than the number that back a fact.

| Id   | Cafe                      | Documents | Known facts | Laptops | Wi-Fi   | Outlets | Seating | Noise   | Total | Score |
| ---- | ------------------------- | --------- | ----------- | ------- | ------- | ------- | ------- | ------- | ----- | ----- |
| 417  | CAPITAL ONE CAFE          | 3         | 4           | 1.50    | 0.75    | 1.00    | 0.45    | unknown | 8.70  | 9     |
| 1049 | KONA COFFEE ROASTERS      | 2         | 4           | 1.50    | 0.25    | 0.75    | 0.75    | unknown | 8.25  | 8     |
| 2652 | Devoción                  | 4         | 3           | 1.50    | 0.67    | 1.00    | unknown | unknown | 8.17  | 8     |
| 356  | CAFE GRUMPY               | 2         | 3           | 1.50    | 1.00    | 0.60    | unknown | unknown | 8.10  | 8     |
| 1389 | ODD FOX COFFEE            | 6         | 3           | 1.50    | 0.75    | unknown | 0.75    | unknown | 8.00  | 8     |
| 61   | AMANO CAFE                | 2         | 4           | 1.50    | 0.50    | 0.50    | unknown | 0.45    | 7.95  | 8     |
| 4611 | Paper Coffee              | 5         | 4           | 1.50    | 0.50    | 0.50    | unknown | 0.45    | 7.95  | 8     |
| 4007 | Pause Cafe                | 3         | 4           | 1.50    | 0.67    | 0.00    | 0.75    | unknown | 7.92  | 8     |
| 2003 | THE CHIPPED CUP           | 3         | 5           | 1.50    | 0.00    | 0.50    | 0.45    | 0.45    | 7.90  | 8     |
| 3194 | Black Cat LES             | 2         | 4           | 1.50    | 0.50    | 0.30    | 0.45    | unknown | 7.75  | 8     |
| 328  | CAFE AMBROSIA             | 2         | 4           | 0.90    | 0.75    | 0.30    | 0.75    | unknown | 7.70  | 8     |
| 3016 | Cafe-Flor                 | 3         | 4           | 0.90    | 0.50    | 1.00    | unknown | 0.00    | 7.40  | 7     |
| 3585 | The Granddaddy            | 2         | 4           | 0.90    | 1.00    | -0.30   | 0.75    | unknown | 7.35  | 7     |
| 3560 | Mottley Kitchen           | 2         | 3           | 1.50    | 0.30    | unknown | 0.45    | unknown | 7.25  | 7     |
| 3726 | Vineapple                 | 3         | 2           | 1.50    | unknown | unknown | unknown | 0.75    | 7.25  | 7     |
| 3672 | Charlotte Cafe            | 2         | 4           | 1.03    | 0.30    | 0.30    | 0.45    | unknown | 7.08  | 7     |
| 1599 | SEY COFFEE                | 7         | 3           | 0.88    | 0.63    | 0.50    | unknown | unknown | 7.01  | 7     |
| 1934 | SUNRISE SUNSET            | 2         | 3           | 0.90    | unknown | 0.60    | unknown | 0.45    | 6.95  | 7     |
| 2066 | THINK COFFEE              | 2         | 4           | 0.90    | 0.30    | 0.30    | 0.45    | unknown | 6.95  | 7     |
| 1374 | NOW OR NEVER COFFEE       | 2         | 3           | 0.90    | 0.30    | 0.60    | unknown | unknown | 6.80  | 7     |
| 608  | DEVOCION                  | 3         | 3           | 1.50    | 0.50    | unknown | -0.23   | unknown | 6.77  | 7     |
| 374  | CAFE LYRIA                | 2         | 3           | 0.90    | 0.30    | unknown | 0.45    | unknown | 6.65  | 7     |
| 971  | IRVING FARM               | 2         | 4           | 0.90    | -0.60   | 0.60    | 0.75    | unknown | 6.65  | 7     |
| 4215 | Ringolevio                | 2         | 3           | 0.90    | 0.30    | unknown | 0.45    | unknown | 6.65  | 7     |
| 477  | CITIZENS OF CHELSEA       | 2         | 3           | 0.90    | 0.30    | 0.30    | unknown | unknown | 6.50  | 7     |
| 611  | DEVOCION                  | 2         | 2           | 0.90    | unknown | 0.60    | unknown | unknown | 6.50  | 7     |
| 1539 | RED ROVER                 | 7         | 2           | 0.90    | unknown | 0.60    | unknown | unknown | 6.50  | 7     |
| 2034 | THE LOST DRAFT            | 2         | 3           | 0.90    | 0.30    | 0.30    | unknown | unknown | 6.50  | 7     |
| 2124 | VARIETY COFFEE ROASTERS   | 2         | 3           | unknown | 0.75    | 0.30    | 0.45    | unknown | 6.50  | 7     |
| 2577 | Madame Sousou Cafe        | 3         | 4           | 0.90    | 0.30    | 0.50    | -0.23   | unknown | 6.47  | 6     |
| 40   | ABOUT COFFEE              | 2         | 2           | 0.90    | unknown | unknown | 0.45    | unknown | 6.35  | 6     |
| 855  | GREY CAFE                 | 2         | 2           | 0.90    | unknown | unknown | unknown | 0.45    | 6.35  | 6     |
| 1273 | MILK & PULL               | 3         | 4           | 0.90    | 0.30    | -0.30   | 0.45    | unknown | 6.35  | 6     |
| 30   | 787 COFFEE                | 2         | 3           | 0.90    | 0.60    | unknown | -0.23   | unknown | 6.27  | 6     |
| 497  | COFFEE & CHISME           | 2         | 2           | 0.90    | unknown | 0.30    | unknown | unknown | 6.20  | 6     |
| 944  | IC BROOKLYN CAFE          | 2         | 2           | 0.90    | 0.30    | unknown | unknown | unknown | 6.20  | 6     |
| 957  | INES CAFE                 | 4         | 2           | 0.90    | 0.30    | unknown | unknown | unknown | 6.20  | 6     |
| 1351 | NGATSO CAFE               | 2         | 3           | 0.90    | 0.60    | -0.30   | unknown | unknown | 6.20  | 6     |
| 1562 | ROOM 205                  | 2         | 3           | 0.90    | 0.60    | -0.30   | unknown | unknown | 6.20  | 6     |
| 1949 | SWEETLEAF COFFEE ROASTERS | 2         | 2           | 0.90    | unknown | 0.30    | unknown | unknown | 6.20  | 6     |
| 2135 | VELVETTE BREW             | 3         | 2           | unknown | 0.60    | 0.60    | unknown | unknown | 6.20  | 6     |
| 2875 | Espresso 77               | 2         | 2           | 0.90    | 0.30    | unknown | unknown | unknown | 6.20  | 6     |
| 478  | CITY LEAGUE COFFEE        | 2         | 2           | unknown | unknown | 0.60    | 0.45    | unknown | 6.05  | 6     |
| 1201 | MADAME BONTE              | 6         | 2           | 0.56    | unknown | unknown | unknown | 0.45    | 6.01  | 6     |
| 1420 | OVERFLOW COFFEE           | 2         | 2           | unknown | 0.60    | 0.30    | unknown | unknown | 5.90  | 6     |
| 1978 | TELEGRAPHE CAFE           | 2         | 3           | 0.90    | 0.30    | unknown | -0.38   | unknown | 5.82  | 6     |
| 1538 | RED PIPES CAFE            | 2         | 2           | unknown | 0.30    | unknown | 0.45    | unknown | 5.75  | 6     |
| 2112 | URBAN BACKYARD            | 2         | 2           | 0.90    | unknown | unknown | -0.23   | unknown | 5.67  | 6     |
| 445  | CHAOTIC GOOD CAFE         | 6         | 2           | unknown | 0.30    | 0.00    | unknown | unknown | 5.30  | 5     |
| 1987 | THAYER                    | 3         | 2           | unknown | 0.30    | unknown | -0.23   | unknown | 5.07  | 5     |
| 18   | 7 GRAMS CAFFE             | 2         | 3           | unknown | 0.50    | -0.30   | -0.23   | unknown | 4.97  | 5     |
| 1055 | KOS KAFFE                 | 4         | 2           | -0.38   | 0.30    | unknown | unknown | unknown | 4.92  | 5     |
| 739  | FELIX ROASTING CO.        | 3         | 2           | unknown | 0.50    | -0.75   | unknown | unknown | 4.75  | 5     |
| 184  | BLACK BRICK               | 3         | 2           | -0.23   | -0.30   | unknown | unknown | unknown | 4.47  | 4     |

How many cafes get each number:

| Score | Cafes |
| ----- | ----- |
| 1     | 0     |
| 2     | 0     |
| 3     | 0     |
| 4     | 1     |
| 5     | 5     |
| 6     | 19    |
| 7     | 18    |
| 8     | 10    |
| 9     | 1     |
| 10    | 0     |

Scores 1 to 3 and 10 are not used today. 27 of the 54 cafes rest entirely on
single-document facts, which holds them near the middle.

## 7. Worked examples

Ids are the database ids, so each line can be looked up. "Source" is the account.

### Example 1: CAPITAL ONE CAFE (cafe 417), score 9

The highest score. Four facts are known and most are good. Seating rests on one document, so it counts at 0.6.

| Subject | Mention | Document | Fact              | Stored value | Reading | Source                  |
| ------- | ------- | -------- | ----------------- | ------------ | ------- | ----------------------- |
| Laptops | 587     | 209      | `laptop_friendly` | `yes`        | 1       | www.westsiderag.com     |
| Laptops | 611     | 210      | `laptop_friendly` | `yes`        | 1       | www.theglobalcircle.com |
| Laptops | 697     | 222      | `laptop_friendly` | `yes`        | 1       | google_maps             |
| Wi-Fi   | 587     | 209      | `wifi`            | `available`  | 0.5     | www.westsiderag.com     |
| Wi-Fi   | 697     | 222      | `wifi`            | `good`       | 1       | google_maps             |
| Outlets | 587     | 209      | `outlets`         | `many`       | 1       | www.westsiderag.com     |
| Outlets | 611     | 210      | `outlets`         | `many`       | 1       | www.theglobalcircle.com |
| Outlets | 697     | 222      | `outlets`         | `many`       | 1       | google_maps             |
| Seating | 697     | 222      | `seating`         | `ample`      | 1       | google_maps             |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 3         | 1.50    |
| Wi-Fi   | 2         | 0.75    |
| Outlets | 3         | 1.00    |
| Seating | 1         | 0.45    |
| Noise   | 0         | unknown |
| Total   |           | 8.70    |
| Score   |           | 9       |

### Example 2: Devoción (cafe 2652), score 8

Sources disagree on Wi-Fi: one says weekdays only, two say good. The average is taken, so Wi-Fi adds 0.67 and not 1.

| Subject | Mention | Document | Fact              | Stored value    | Reading | Source             |
| ------- | ------- | -------- | ----------------- | --------------- | ------- | ------------------ |
| Laptops | 2942    | 488      | `laptop_friendly` | `yes`           | 1       | theworkingline.com |
| Laptops | 3041    | 494      | `laptop_friendly` | `yes`           | 1       | studynearby.com    |
| Wi-Fi   | 2942    | 488      | `wifi`            | `weekdays_only` | 0       | theworkingline.com |
| Wi-Fi   | 3010    | 492      | `wifi`            | `good`          | 1       | studynearby.com    |
| Wi-Fi   | 3041    | 494      | `wifi`            | `good`          | 1       | studynearby.com    |
| Outlets | 3010    | 492      | `outlets`         | `many`          | 1       | studynearby.com    |
| Outlets | 3041    | 494      | `outlets`         | `many`          | 1       | studynearby.com    |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 2         | 1.50    |
| Wi-Fi   | 3         | 0.67    |
| Outlets | 2         | 1.00    |
| Seating | 0         | unknown |
| Noise   | 0         | unknown |
| Total   |           | 8.17    |
| Score   |           | 8       |

### Example 3: Pause Cafe (cafe 4007), score 8

Sources disagree on outlets: one says many, two say few. They cancel to 0, which is shown as a known fact worth nothing.

| Subject | Mention | Document | Fact              | Stored value | Reading | Source             |
| ------- | ------- | -------- | ----------------- | ------------ | ------- | ------------------ |
| Laptops | 515     | 203      | `laptop_friendly` | `yes`        | 1       | theworkingline.com |
| Laptops | 1845    | 352      | `laptop_friendly` | `yes`        | 1       | theworkingline.com |
| Wi-Fi   | 515     | 203      | `wifi`            | `good`       | 1       | theworkingline.com |
| Wi-Fi   | 1814    | 346      | `wifi`            | `available`  | 0.5     | theworkingline.com |
| Wi-Fi   | 1845    | 352      | `wifi`            | `available`  | 0.5     | theworkingline.com |
| Outlets | 515     | 203      | `outlets`         | `many`       | 1       | theworkingline.com |
| Outlets | 1814    | 346      | `outlets`         | `few`        | -0.5    | theworkingline.com |
| Outlets | 1845    | 352      | `outlets`         | `few`        | -0.5    | theworkingline.com |
| Seating | 1814    | 346      | `seating`         | `ample`      | 1       | theworkingline.com |
| Seating | 1845    | 352      | `seating`         | `ample`      | 1       | theworkingline.com |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 2         | 1.50    |
| Wi-Fi   | 3         | 0.67    |
| Outlets | 3         | 0.00    |
| Seating | 2         | 0.75    |
| Noise   | 0         | unknown |
| Total   |           | 7.92    |
| Score   |           | 8       |

### Example 4: SEY COFFEE (cafe 1599), score 7

Seven documents mention it. One says there is a time limit on laptops; in that document the time limit and "limited" are averaged first, then the three documents.

| Subject | Mention | Document | Fact              | Stored value | Reading | Source             |
| ------- | ------- | -------- | ----------------- | ------------ | ------- | ------------------ |
| Laptops | 631     | 211      | `laptop_friendly` | `limited`    | -0.25   | r/Brooklyn         |
| Laptops | 631     | 211      | `laptop_policy`   | `time_limit` | -0.25   | r/Brooklyn         |
| Laptops | 2948    | 488      | `laptop_friendly` | `yes`        | 1       | theworkingline.com |
| Laptops | 2984    | 490      | `laptop_friendly` | `yes`        | 1       | studynearby.com    |
| Wi-Fi   | 2948    | 488      | `wifi`            | `available`  | 0.5     | theworkingline.com |
| Wi-Fi   | 2984    | 490      | `wifi`            | `available`  | 0.5     | studynearby.com    |
| Wi-Fi   | 3016    | 492      | `wifi`            | `good`       | 1       | studynearby.com    |
| Wi-Fi   | 3047    | 494      | `wifi`            | `available`  | 0.5     | studynearby.com    |
| Outlets | 2948    | 488      | `outlets`         | `some`       | 0.5     | theworkingline.com |
| Outlets | 2984    | 490      | `outlets`         | `some`       | 0.5     | studynearby.com    |
| Outlets | 3016    | 492      | `outlets`         | `some`       | 0.5     | studynearby.com    |
| Outlets | 3047    | 494      | `outlets`         | `some`       | 0.5     | studynearby.com    |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 3         | 0.88    |
| Wi-Fi   | 4         | 0.63    |
| Outlets | 4         | 0.50    |
| Seating | 0         | unknown |
| Noise   | 0         | unknown |
| Total   |           | 7.01    |
| Score   |           | 7       |

### Example 5: IRVING FARM (cafe 971), score 7

A confirmed bad fact (no Wi-Fi) costs points, and good outlets and seats make up for it.

| Subject | Mention | Document | Fact              | Stored value | Reading | Source             |
| ------- | ------- | -------- | ----------------- | ------------ | ------- | ------------------ |
| Laptops | 392     | 193      | `laptop_friendly` | `yes`        | 1       | r/Upperwestside    |
| Wi-Fi   | 1894    | 359      | `wifi`            | `none`       | -1      | theworkingline.com |
| Outlets | 1894    | 359      | `outlets`         | `many`       | 1       | theworkingline.com |
| Seating | 392     | 193      | `seating`         | `ample`      | 1       | r/Upperwestside    |
| Seating | 1894    | 359      | `seating`         | `ample`      | 1       | theworkingline.com |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 1         | 0.90    |
| Wi-Fi   | 1         | -0.60   |
| Outlets | 1         | 0.60    |
| Seating | 2         | 0.75    |
| Noise   | 0         | unknown |
| Total   |           | 6.65    |
| Score   |           | 7       |

### Example 6: The Granddaddy (cafe 3585), score 7

Few outlets, from one document, costs a little.

| Subject | Mention | Document | Fact              | Stored value | Reading | Source             |
| ------- | ------- | -------- | ----------------- | ------------ | ------- | ------------------ |
| Laptops | 1847    | 352      | `laptop_friendly` | `yes`        | 1       | theworkingline.com |
| Wi-Fi   | 520     | 203      | `wifi`            | `good`       | 1       | theworkingline.com |
| Wi-Fi   | 1847    | 352      | `wifi`            | `good`       | 1       | theworkingline.com |
| Outlets | 1847    | 352      | `outlets`         | `few`        | -0.5    | theworkingline.com |
| Seating | 520     | 203      | `seating`         | `ample`      | 1       | theworkingline.com |
| Seating | 1847    | 352      | `seating`         | `ample`      | 1       | theworkingline.com |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 1         | 0.90    |
| Wi-Fi   | 2         | 1.00    |
| Outlets | 1         | -0.30   |
| Seating | 2         | 0.75    |
| Noise   | 0         | unknown |
| Total   |           | 7.35    |
| Score   |           | 7       |

### Example 7: MADAME BONTE (cafe 1201), score 6

Sources disagree on laptops: one says limited, one says yes. Six documents mention it, but only three carry a scored fact.

| Subject | Mention | Document | Fact              | Stored value | Reading | Source                |
| ------- | ------- | -------- | ----------------- | ------------ | ------- | --------------------- |
| Laptops | 58      | 19       | `laptop_friendly` | `limited`    | -0.25   | r/AskNYC              |
| Laptops | 75      | 25       | `laptop_friendly` | `yes`        | 1       | r/NYCbitcheswithtaste |
| Noise   | 699     | 224      | `noise`           | `quiet`      | 1       | google_maps           |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 2         | 0.56    |
| Wi-Fi   | 0         | unknown |
| Outlets | 0         | unknown |
| Seating | 0         | unknown |
| Noise   | 1         | 0.45    |
| Total   |           | 6.01    |
| Score   |           | 6       |

### Example 8: FELIX ROASTING CO. (cafe 739), score 5

No or few outlets, from two documents, outweighs the Wi-Fi.

| Subject | Mention | Document | Fact      | Stored value | Reading | Source             |
| ------- | ------- | -------- | --------- | ------------ | ------- | ------------------ |
| Wi-Fi   | 490     | 202      | `wifi`    | `available`  | 0.5     | theworkingline.com |
| Wi-Fi   | 508     | 203      | `wifi`    | `available`  | 0.5     | theworkingline.com |
| Outlets | 490     | 202      | `outlets` | `none`       | -1      | theworkingline.com |
| Outlets | 508     | 203      | `outlets` | `few`        | -0.5    | theworkingline.com |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 0         | unknown |
| Wi-Fi   | 2         | 0.50    |
| Outlets | 2         | -0.75   |
| Seating | 0         | unknown |
| Noise   | 0         | unknown |
| Total   |           | 4.75    |
| Score   |           | 5       |

### Example 9: THAYER (cafe 1987), score 5

Limited seating takes back most of what Wi-Fi added.

| Subject | Mention | Document | Fact      | Stored value | Reading | Source        |
| ------- | ------- | -------- | --------- | ------------ | ------- | ------------- |
| Wi-Fi   | 773     | 275      | `wifi`    | `available`  | 0.5     | jaceyadler    |
| Seating | 1150    | 348      | `seating` | `limited`    | -0.5    | r/eastvillage |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 0         | unknown |
| Wi-Fi   | 1         | 0.30    |
| Outlets | 0         | unknown |
| Seating | 1         | -0.23   |
| Noise   | 0         | unknown |
| Total   |           | 5.07    |
| Score   |           | 5       |

### Example 10: BLACK BRICK (cafe 184), score 4

The lowest score. Both known facts are bad, and each rests on one document, so the score only drops to 4.

| Subject | Mention | Document | Fact              | Stored value | Reading | Source          |
| ------- | ------- | -------- | ----------------- | ------------ | ------- | --------------- |
| Laptops | 2956    | 490      | `laptop_friendly` | `limited`    | -0.25   | studynearby.com |
| Wi-Fi   | 400     | 194      | `wifi`            | `unreliable` | -0.5    | r/williamsburg  |

| Part    | Documents | Points  |
| ------- | --------- | ------- |
| Start   |           | 5.00    |
| Laptops | 1         | -0.23   |
| Wi-Fi   | 1         | -0.30   |
| Outlets | 0         | unknown |
| Seating | 0         | unknown |
| Noise   | 0         | unknown |
| Total   |           | 4.47    |
| Score   |           | 4       |

### Below the floor: BARNES & NOBLE CAFE (cafe 136), no score

Four subjects are known, but all come from one document (mention 573, document
207), and the floor asks for two documents. It would otherwise score 7.

| Known facts | Documents |
| ----------- | --------- |
| 4           | 1         |

## 8. Questions for the owner

1. Should the number mean "how good a place to work", as proposed, or something else?
2. Are the weights right (laptops 1.5, Wi-Fi 1, outlets 1, seating 0.75, noise 0.75), and should a single-document fact count 0.6?
3. Which floor: A (54 cafes), B (38) or C (42)?
4. Should two documents from the same website or subreddit count as one voice, not two?
5. Is it acceptable that a cafe we know little about stays near the middle, or should the score be shown with how many facts it rests on?

### Owner's answer

Status: waiting for the owner

## Appendix: the query

Read only. It lists every confirmed fact behind the trial table; the floor
counts come from grouping these rows by cafe. The query counts any stored value
as known; today's data has none outside the points table, so it matches the rule
in section 3.

```sql
with m as (
  select m.id, m.cafe_id, m.document_id, m.attributes, c.name,
         coalesce(d.account_handle, d.source_name) as account
  from cafe_mentions m
  join cafes c on c.id = m.cafe_id
  join documents d on d.id = m.document_id
  where c.match_exclude is null
    and m.superseded_at is null
    and m.needs_review = false
),
f as (
  select m.cafe_id, m.id as mention, m.document_id, m.account,
         a.key as fact, a.value->>'value' as stored_value,
         case when a.key in ('laptop_friendly', 'laptop_policy')
              then 'laptops' else a.key end as subject
  from m, jsonb_each(m.attributes) a
  where a.key in ('wifi', 'outlets', 'seating', 'noise',
                  'laptop_friendly', 'laptop_policy')
    and a.value->>'value' is not null
),
per_cafe as (
  select cafe_id, min(name) as name,
         count(distinct document_id) as documents,
         count(distinct account) as accounts
  from m group by cafe_id
),
per_fact as (
  select cafe_id, count(distinct subject) as known_facts,
         count(distinct document_id) as fact_documents
  from f group by cafe_id
)
select p.*, k.known_facts, k.fact_documents,
       f.mention, f.document_id, f.fact, f.stored_value
from per_cafe p
join per_fact k using (cafe_id)
join f using (cafe_id)
where k.known_facts >= 2 and p.documents >= 2  -- option A
order by p.cafe_id, f.mention, f.fact;
```

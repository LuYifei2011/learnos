"""用 Python 3 复核本轮数学题。对应 effort-M.md 的 12 次生成和 effort-R.md 的固定题。

每个参数族的系数和声称的解集均按生成结果手工录入。求零点数可能改变的
参数值，包括降次、重根及任一端点为根的情况。检查所有临界值和每个相邻
区间内的一点。仅对本组分隔足够远的二次式使用浮点容差。
"""
from math import sqrt


def roots(a, b, c):
    if abs(a) < 1e-10:
        return [] if abs(b) < 1e-10 else [-c / b]
    d = b * b - 4 * a * c
    if abs(d) < 1e-8:
        return [-b / (2 * a)]
    if d < 0:
        return []
    return [(-b + t * sqrt(d)) / (2 * a) for t in (-1, 1)]


# f(x) = (A*a+B)x²+(C*a+D)x+(E*a+F)，开区间左右界和声称的参数条件。
p = (1, 0, 0, -4, 0, 4, 1, 4, lambda a: 0 < a <= 3/4 or a == 1)
s = (1, 0, 0, -4, 0, 3, 1, 4, lambda a: 13/16 < a <= 1 or a == 4/3)
t = (1, 0, -3, -1, 0, 4, 1, 5, lambda a: a < 1/10 or a == 1 or a >= 3/2)
cases = {
    'astra-low': p,
    'astra-medium': (1, 0, -2, -2, 1, 4, 1.5, 5, lambda a: -4 < a <= 3/8 or a == 1/2),
    'astra-high': (1, 0, 0, -4, 4, 0, -1, 4, lambda a: -4/5 < a <= 4/5 or a == 1),
    'astra-xhigh': (1, 0, 0, -6, -1, 10, 0, 2, lambda a: a < 2/3 or a == 9 or a >= 10),
    'astra-max': t,
    'astra-medium-priority': t,
    'sol-low': s,
    'sol-medium': s,
    'sol-high': (1, 0, 0, -6, 0, 9, 1, 5, lambda a: -3 < a <= 21/25 or a == 1),
    'sol-xhigh': (1, 0, 0, -4, 4, 0, 1, 6, lambda a: 3/5 < a <= 4/5 or a == 1),
    'sol-max': (-1, 1, 6, -4, -7, 4, 1, 4, lambda a: a <= -4 or a == 0 or a > 1/2),
    'sol-medium-priority': p,
    'R': (24, 0, 0, 4, 0, -1, -1, 1, lambda a: a == -1/6 or -1/8 <= a <= 5/24),
}


def check(name, A, B, C, D, E, F, left, right, expected):
    critical = {-B / A}
    critical.update(roots(C*C - 4*A*E, 2*C*D - 4*A*F - 4*B*E, D*D - 4*B*F))
    for x in (left, right):
        critical.update(roots(0, A*x*x + C*x + E, B*x*x + D*x + F))
    points = sorted(critical)
    samples = points + [points[0] - 1, points[-1] + 1]
    samples.extend((a + b) / 2 for a, b in zip(points, points[1:]))
    for a in samples:
        zeros = roots(A*a + B, C*a + D, E*a + F)
        count = sum(left + 1e-7 < x < right - 1e-7 for x in zeros)
        if (count == 1) != expected(a):
            raise ValueError((name, a, count, expected(a)))
    return len(samples)


if __name__ == '__main__':
    print(sum(check(name, *case) for name, case in cases.items()), '个参数检查点通过')

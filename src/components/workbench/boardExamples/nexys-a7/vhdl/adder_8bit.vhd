-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Ziddan Yanuar
--
-- Bab 7 - the adder grown to eight bits: eight full adders chained by their carry, one
-- per bit, in the same `component` / `port map` shape `adder_3bit` uses. The lab's truth
-- table (`Adder_8bit.docx`) is this design on the board: `a` on SW[7:0], `b` on SW[15:8],
-- `cin` on BTNC, `sum` on LED[7:0] and `cout` on LED[8], so the sixteen switches hold
-- both operands and the LEDs show the sum with its carry out.
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity adder_8bit is
    Port ( a : in std_logic_vector (7 downto 0);
        b : in std_logic_vector (7 downto 0);
        cin : in STD_LOGIC;
        sum : out std_logic_vector (7 downto 0);
        cout : out STD_LOGIC);
end adder_8bit;

architecture Behavioral of adder_8bit is
component fulladder
port ( a : in std_logic;
    b : in std_logic;
    cin : in std_logic;
    s : out std_logic;
    cout : out std_logic);
end component;

signal c1,c2,c3,c4,c5,c6,c7:std_logic;
begin
fa1:fulladder port map(a(0),b(0),cin,sum(0),c1);
fa2:fulladder port map(a(1),b(1),c1,sum(1),c2);
fa3:fulladder port map(a(2),b(2),c2,sum(2),c3);
fa4:fulladder port map(a(3),b(3),c3,sum(3),c4);
fa5:fulladder port map(a(4),b(4),c4,sum(4),c5);
fa6:fulladder port map(a(5),b(5),c5,sum(5),c6);
fa7:fulladder port map(a(6),b(6),c6,sum(6),c7);
fa8:fulladder port map(a(7),b(7),c7,sum(7),cout);
end Behavioral;

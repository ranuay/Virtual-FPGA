-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Ziddan Yanuar
--
-- Bab 7 - a testbench for the Top Module, in the handout's port list (`c` is the carry
-- and borrow *in*, from SW6). Run this file on its own: the board flow leaves `_tb`
-- files out of its analysis, so having it in the project never breaks Program Device.
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity alu_tb is
end alu_tb;

architecture sim of alu_tb is
    component alu is
        Port ( a      : in  STD_LOGIC_VECTOR (2 downto 0);
               b      : in  STD_LOGIC_VECTOR (2 downto 0);
               c      : in  STD_LOGIC;
               sel    : in  STD_LOGIC_VECTOR (1 downto 0);
               result : out STD_LOGIC_VECTOR (5 downto 0));
    end component;

    signal a, b   : STD_LOGIC_VECTOR (2 downto 0) := "000";
    signal sel    : STD_LOGIC_VECTOR (1 downto 0) := "00";
    signal c      : STD_LOGIC := '0';
    signal result : STD_LOGIC_VECTOR (5 downto 0);
begin
    DUT: alu port map (a => a, b => b, c => c, sel => sel, result => result);

    stimulus: process
    begin
        a <= "101"; b <= "011";
        sel <= "00"; wait for 10 ns;  -- 5 + 3 = 8
        sel <= "01"; wait for 10 ns;  -- 5 - 3 = 2
        sel <= "10"; wait for 10 ns;  -- 5 * 3 = 15
        sel <= "11"; wait for 10 ns;  -- 5 > 3  -> 000100

        c <= '1';
        sel <= "00"; wait for 10 ns;  -- 5 + 3 + 1 = 9
        sel <= "01"; wait for 10 ns;  -- 5 - 3 - 1 = 1
        c <= '0';

        a <= "010"; b <= "010";
        sel <= "00"; wait for 10 ns;  -- 2 + 2 = 4
        sel <= "01"; wait for 10 ns;  -- 2 - 2 = 0
        sel <= "11"; wait for 10 ns;  -- equal -> 000010
        wait;
    end process;
end sim;
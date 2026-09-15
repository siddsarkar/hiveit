"use client";

import type { ComponentProps, ComponentType } from "react";
import { Activity as ReiconEventsIcon } from "reicon-react/icons/Activity";
import { ArrowLeft as ReiconArrowLeftIcon } from "reicon-react/icons/ArrowLeft";
import { ArrowRight as ReiconArrowRightIcon } from "reicon-react/icons/ArrowRight";
import { Bookmark as ReiconReportsIcon } from "reicon-react/icons/Bookmark";
import { Calendar as ReiconCalendarIcon } from "reicon-react/icons/Calendar";
import { ChartLine as ReiconTrendsIcon } from "reicon-react/icons/ChartLine";
import { Check as ReiconCheckIcon } from "reicon-react/icons/Check";
import { ChevronDown as ReiconChevronDownIcon } from "reicon-react/icons/ChevronDown";
import { ChevronExpandY as ReiconChevronUpDownIcon } from "reicon-react/icons/ChevronExpandY";
import { ChevronRight as ReiconChevronRightIcon } from "reicon-react/icons/ChevronRight";
import { Copy as ReiconCopyIcon } from "reicon-react/icons/Copy";
import { Filter as ReiconFunnelIcon } from "reicon-react/icons/Filter";
import { Grid2 as ReiconOverviewIcon } from "reicon-react/icons/Grid2";
import { Home as ReiconHomeIcon } from "reicon-react/icons/Home";
import { Key as ReiconKeyIcon } from "reicon-react/icons/Key";
import { Layers as ReiconRetentionIcon } from "reicon-react/icons/Layers";
import { Lightning as ReiconActivityIcon } from "reicon-react/icons/Lightning";
import { Logout as ReiconSignOutIcon } from "reicon-react/icons/Logout";
import { Menu as ReiconMenuIcon } from "reicon-react/icons/Menu";
import { Moon as ReiconMoonIcon } from "reicon-react/icons/Moon";
import { Palette as ReiconAppearanceIcon } from "reicon-react/icons/Palette";
import { Plus as ReiconPlusIcon } from "reicon-react/icons/Plus";
import { Refresh as ReiconRefreshIcon } from "reicon-react/icons/Refresh";
import { Search as ReiconSearchIcon } from "reicon-react/icons/Search";
import { Settings as ReiconSettingsIcon } from "reicon-react/icons/Settings";
import { Sun as ReiconSunIcon } from "reicon-react/icons/Sun";
import { Trash as ReiconTrashIcon } from "reicon-react/icons/Trash";
import { TrendDown as ReiconTrendDownIcon } from "reicon-react/icons/TrendDown";
import { TrendUp as ReiconTrendUpIcon } from "reicon-react/icons/TrendUp";
import { Users as ReiconUsersIcon } from "reicon-react/icons/Users";
import { X as ReiconCloseIcon } from "reicon-react/icons/X";

/**
 * The dashboard's icon vocabulary, drawn from Reicon (reicon.dev, MIT). One
 * name per meaning so the chrome stays consistent; per-icon imports keep the
 * bundle to the handful actually used. Every icon here is decorative: the
 * text beside it (or an sr-only label) carries the meaning, so the SVG is
 * hidden from assistive tech unless a caller says otherwise.
 */
type IconProps = ComponentProps<"svg"> & { readonly size?: number | string };

function decorative(Icon: ComponentType<IconProps>): ComponentType<IconProps> {
  const Decorative = (props: IconProps) => <Icon aria-hidden focusable="false" {...props} />;
  Decorative.displayName = Icon.displayName ?? "Icon";
  return Decorative;
}

export const EventsIcon = decorative(ReiconEventsIcon);
export const ArrowLeftIcon = decorative(ReiconArrowLeftIcon);
export const ArrowRightIcon = decorative(ReiconArrowRightIcon);
export const ReportsIcon = decorative(ReiconReportsIcon);
export const CalendarIcon = decorative(ReiconCalendarIcon);
export const TrendsIcon = decorative(ReiconTrendsIcon);
export const CheckIcon = decorative(ReiconCheckIcon);
export const ChevronDownIcon = decorative(ReiconChevronDownIcon);
export const ChevronUpDownIcon = decorative(ReiconChevronUpDownIcon);
export const ChevronRightIcon = decorative(ReiconChevronRightIcon);
export const CopyIcon = decorative(ReiconCopyIcon);
export const FunnelIcon = decorative(ReiconFunnelIcon);
export const OverviewIcon = decorative(ReiconOverviewIcon);
export const HomeIcon = decorative(ReiconHomeIcon);
export const KeyIcon = decorative(ReiconKeyIcon);
export const RetentionIcon = decorative(ReiconRetentionIcon);
export const ActivityIcon = decorative(ReiconActivityIcon);
export const SignOutIcon = decorative(ReiconSignOutIcon);
export const MenuIcon = decorative(ReiconMenuIcon);
export const MoonIcon = decorative(ReiconMoonIcon);
export const AppearanceIcon = decorative(ReiconAppearanceIcon);
export const PlusIcon = decorative(ReiconPlusIcon);
export const RefreshIcon = decorative(ReiconRefreshIcon);
export const SearchIcon = decorative(ReiconSearchIcon);
export const SettingsIcon = decorative(ReiconSettingsIcon);
export const SunIcon = decorative(ReiconSunIcon);
export const TrashIcon = decorative(ReiconTrashIcon);
export const TrendDownIcon = decorative(ReiconTrendDownIcon);
export const TrendUpIcon = decorative(ReiconTrendUpIcon);
export const UsersIcon = decorative(ReiconUsersIcon);
export const CloseIcon = decorative(ReiconCloseIcon);

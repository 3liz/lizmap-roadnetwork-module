<div class="road_network">
  <h3>
    <span class="title">
      <button type="button" class="btn-roadnetwork-clear btn btn-mini btn-sm btn-link"
        title="{@roadnetwork~dictionary.dock.close@}">&times;</button>
      <span class="icon"><i class="icon-road icon-white"></i></span>
      <span class="text">&nbsp;{@roadnetwork~dictionary.dock.title@}&nbsp;</span>
    </span>
  </h3>
  <div class="menu-content">
    <form id="road_network_form" class="road_network_form">
      <table class="road_network_table" border="0" cellpadding="2" cellspacing="1">
        <tbody>
          <tr>
            <th>{@roadnetwork~dictionary.form.road@}</th>
            <td colspan="2">
              <input list="rd_road_code_list" id="rd_road_code" name="rd_road_code" value="" placeholder="Ex: D1"/>
              <!-- Filled by the script with the roads of the WFS layer -->
              <datalist id="rd_road_code_list" name="road_code_list">
                <option value=""></option>
              </datalist>
            </td>
          </tr>
          <tr>
            <th>{@roadnetwork~dictionary.form.marker@}</th>
            <th>{@roadnetwork~dictionary.form.abscissa@}</th>
            <th>{@roadnetwork~dictionary.form.cumulative@}</th>
          </tr>
          <tr>
            <td><input type="number" min="0" max="500" step="1" id="rd_marker_code" name="marker_code" value="0" placeholder="Ex: 3"/></td>
            <td><input type="number" min="0" max="2000" step="0.1" id="rd_abscissa" name="abscissa" value="0" placeholder="Ex: 10.5"/></td>
            <td><input type="number" min="0" max="500000" step="0.1" id="rd_cumulative" name="cumulative" value="" placeholder="" disabled="disabled"/></td>
          </tr>
          <tr>
            <th>{@roadnetwork~dictionary.form.offset@}</th>
            <th>{@roadnetwork~dictionary.form.side@}</th>
            <td></td>
          </tr>
          <tr>
            <td><input type="number" min="0" max="100" step="0.1" id="rd_offset" name="offset" value="0" placeholder="Ex: 2.5"/></td>
            <td>
              <select id="rd_side" name="side">
                <option value="left" selected>{@roadnetwork~dictionary.form.side.left@}</option>
                <option value="right">{@roadnetwork~dictionary.form.side.right@}</option>
              </select>
            </td>
            <td>
              <button id="rd_button_center_from_form_references" class="btn road_network_btn">{@roadnetwork~dictionary.form.center@}</button>
            </td>
          </tr>
          <tr>
            <td colspan="3">
              <div>
                <input type="checkbox" id="rd_toggle_hover" name="toggle_hover">
                <label for="rd_toggle_hover">{@roadnetwork~dictionary.form.hover@}</label>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <input type="hidden" id="rd_point_wkt" name="point_wkt" />
    </form>
  </div>
</div>
